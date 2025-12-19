const cds = require('@sap/cds');
const { GoogleGenerativeAI } = require("@google/generative-ai");

module.exports = cds.service.impl(async function() {
    
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const MODEL_NAME = "gemini-1.5-flash"; 

    // --- 1. KEEPING YOUR EXISTING AI LOGIC UNTOUCHED ---
    function calculateLocally(description) {
        // ... (Your exact Local Calculation Logic from previous chat) ...
        const desc = description.toUpperCase();
        let moveType = "G";
        let indices = {};

        if (desc.includes("CUT") || desc.includes("SLICE") || desc.includes("FASTEN") || desc.includes("LOOSEN") || desc.includes("WRITE") || desc.includes("TOOL")) {
            moveType = "T";
        } else if (desc.includes("PUSH") || desc.includes("PULL") || desc.includes("TURN") || desc.includes("CRANK")) {
            moveType = "C";
        }

        if (moveType === "T") {
            indices = { A1:0, B1:0, G1:0, A2:0, B2:0, P1:0, T:1, A3:0, B3:0, P2:0, A4:0 };
            if (desc.includes("REACH") || desc.includes("GRASP")) { indices.A1 = 1; indices.G1 = 1; }
            if (desc.startsWith("MOVE")) { indices.A1 = 0; indices.G1 = 0; }
            if (desc.includes("3-4 STEPS")) indices.A2 = 6;
            if (desc.includes("PUT") || desc.includes("PLACE") || desc.includes("ON STRAP")) indices.P1 = 1;
            if (desc.includes("CUT") || desc.includes("SLICE")) indices.T = 3;
            if (desc.includes("LOOSEN") || desc.includes("FASTEN")) indices.T = 3;
            if (desc.includes("MEASURE")) indices.T = 6;
        } else if (moveType === "C") {
            indices = { A1:0, B1:0, G:1, M:1, X:0, I:0, A2:0 };
            if (desc.includes("REACH") || desc.includes("GRASP")) indices.A1 = 1;
            if (desc.includes("PUSH") || desc.includes("PULL")) indices.M = 1; 
            if (desc.includes("HEAVY") || desc.includes("RESISTANCE")) indices.M = 3;
        } else {
            indices = { A1:0, B1:0, G:1, A2:0, B2:0, P:0, A3:0 };
            if (desc.startsWith("MOVE")) { indices.A1 = 0; indices.G = 0; }
            else if (desc.includes("REACH")) { indices.A1 = 1; indices.G = 1; }
            if (desc.includes("3-4 STEPS")) indices.A2 = 6;
            if (desc.includes("TOSS") || desc.includes("THROW")) indices.P = 0;
            else if (desc.includes("PUT") || desc.includes("PLACE")) indices.P = 1;
        }
        return { description, moveType, indices, method: "Rule-Based Fallback" };
    }

    async function generateOrFallback(prompt, tasksList) {
        const model = genAI.getGenerativeModel({ model: MODEL_NAME });
        try {
            const result = await model.generateContent(prompt);
            const text = result.response.text();
            const jsonStr = text.replace(/```json/g, '').replace(/```/g, '').trim();
            return JSON.parse(jsonStr);
        } catch (error) {
            console.warn("⚠️ AI Blocked/Failed. Using Excel Rules Fallback.");
            return tasksList.map(taskDesc => calculateLocally(taskDesc));
        }
    }

    const MOST_PROMPT = `
    You are an Industrial Engineer. Replicate this Excel Logic exactly.
    1. "REACH GRASP" -> A1 G1.
    2. "MOVE 3-4 STEPS" -> A6.
    3. "PUT ON" or "PLACE" -> P1.
    4. "TOSS" -> P0.
    5. "MOVE..." (at start) -> G0.
    6. "SLICE/CUT" -> T3.
    OUTPUT JSON ARRAY ONLY.
    `;

    this.on('AnalyzeSession', async (req) => {
        const { sessionID, fullTranscript } = req.data;
        const subTasks = [];
        let totalTime = 0;

        try {
            const rawSegments = fullTranscript.replace(/\n/g, ',').split(',');
            const tasksList = rawSegments.map(s => s.trim()).filter(s => s.length > 0);

            if (tasksList.length === 0) return { status: "Empty Input", processedItems: 0 };

            const aiDataArray = await generateOrFallback(`${MOST_PROMPT}\n\nINPUT:\n${JSON.stringify(tasksList)}`, tasksList);

            for (let i = 0; i < aiDataArray.length; i++) {
                const item = aiDataArray[i];
                const idxSum = Object.values(item.indices || {}).reduce((a, b) => a + parseInt(b || 0), 0);
                const tmu = idxSum * 10; 
                const seconds = tmu * 0.036;

                subTasks.push({
                    parent_ID: sessionID,
                    sequenceNo: i + 1,
                    description: item.description,
                    moveType: item.moveType, 
                    variant: "BASIC",
                    parameterIndices: JSON.stringify(item.indices), 
                    totalTMU: tmu,
                    standardSeconds: seconds,
                    aiReasoning: item.method || "AI + Excel Rules"
                });
                totalTime += seconds;
            }

            const tx = cds.transaction(req);
            await tx.run(INSERT.into('sap.most.poc.SubTasks').entries(subTasks));
            await tx.run(UPDATE('sap.most.poc.WorkSessions')
                .set({ totalStandardTime: totalTime, status: 'ANALYZED' })
                .where({ ID: sessionID }));

            return { status: "Success", processedItems: subTasks.length };

        } catch (error) {
            console.error("❌ Error:", error.message);
            return { status: "Error", processedItems: 0 };
        }
    });

    // --- 2. NEW: SYNC TO HANA ACTION ---
    this.on('SyncToHANA', async (req) => {
        const { sessionID } = req.data;
        
        // 1. Get Session Data
        const session = await SELECT.one.from('sap.most.poc.WorkSessions').where({ ID: sessionID });
        if (!session) return req.error(404, "Session not found");

        // 2. Generate Realistic SAP IDs (Simulation)
        // Random Confirmation Number (e.g., 00045912)
        const randomConfID = "000" + Math.floor(10000 + Math.random() * 90000);
        const randomOrderID = "100" + Math.floor(10000 + Math.random() * 90000);

        // 3. Prepare Entry for "S4HANA_Confirmations" Table
        const hanaEntry = {
            ConfirmationID: randomConfID,
            OrderID: randomOrderID,
            Operation: "0010", // Standard Op
            WorkCenter: "ASM-01",
            Plant: session.plant || "1001",
            ActivityType: "LABOR_MOST",
            YieldQty: 1.000,
            StandardValue: session.totalStandardTime, // The important value!
            Unit: "S",
            PostingDate: new Date().toISOString().split('T')[0],
            HeaderText: `MOST Analysis: ${session.sessionName}`
        };

        const tx = cds.transaction(req);
        
        // 4. Insert into Replica Table
        await tx.run(INSERT.into('sap.most.poc.S4HANA_Confirmations').entries(hanaEntry));
        
        // 5. Update Local Session Status
        await tx.run(UPDATE('sap.most.poc.WorkSessions').set({ status: 'SYNCED' }).where({ ID: sessionID }));

        return { status: "Success", syncedCount: 1 };
    });
    // --- NEW: DELETE SESSION ACTION ---
    this.on('DeleteSession', async (req) => {
        const { sessionID } = req.data;
        
        try {
            const tx = cds.transaction(req);
            
            // 1. Delete all SubTasks associated with this session
            await tx.run(DELETE.from('sap.most.poc.SubTasks').where({ parent_ID: sessionID }));
            
            // 2. Delete the Session itself
            await tx.run(DELETE.from('sap.most.poc.WorkSessions').where({ ID: sessionID }));

            return { status: "Success" };
        } catch (error) {
            console.error("Delete Failed:", error);
            req.error(500, "Failed to delete session");
        }
    });
    // ... inside module.exports ...

    // ... inside module.exports ...

    this.on('AskCopilot', async (req) => {
        const { sessionID, userQuery } = req.data;
        
        // 1. Fetch Context (same as before)
        let contextData = "No active session.";
        if (sessionID) {
            const session = await SELECT.one.from('sap.most.poc.WorkSessions').where({ ID: sessionID });
            const tasks = await SELECT.from('sap.most.poc.SubTasks').where({ parent_ID: sessionID });
            if (session) {
                contextData = JSON.stringify({
                    currentSession: session.sessionName,
                    steps: tasks.map(t => ({ step: t.sequenceNo, desc: t.description, code: t.variant }))
                });
            }
        }

        // 2. The "Agent" Prompt
        const prompt = `
            You are an AI Agent for Mahindra & Mahindra.
            USER QUERY: "${userQuery}"
            CURRENT CONTEXT: ${contextData}

            INSTRUCTIONS:
            - Analyze the user's intent.
            - If they want to CREATE a new session, you MUST return a JSON object (and nothing else):
              {"action": "CREATE_SESSION", "name": "Extracted Name From Query"}
            - If they want to perform regular chat, just return the plain text answer.
            
            EXAMPLES:
            - User: "Create a session for Tyre Install" -> Output: {"action": "CREATE_SESSION", "name": "Tyre Install"}
            - User: "New session please" -> Output: {"action": "CREATE_SESSION", "name": "New Session"}
            - User: "How do I save time?" -> Output: "You can save time by..."
        `;

        // 3. Call Gemini (v1.5-flash-001)
        const model = genAI.getGenerativeModel({ model: "gemini-2.5-pro" });
        const result = await model.generateContent(prompt);
        let responseText = result.response.text();

        // 4. COMMAND INTERPRETER (The "Hands")
        try {
            // Try to parse if it's a JSON command
            // (Gemini might wrap JSON in ```json blocks, remove them)
            const cleanJson = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
            
            if (cleanJson.startsWith('{') && cleanJson.includes('"action": "CREATE_SESSION"')) {
                const command = JSON.parse(cleanJson);
                
                // EXECUTE THE DATABASE INSERT
                const newID = cds.utils.uuid();
                const sessionName = command.name || "AI Created Session";
                
                await INSERT.into('sap.most.poc.WorkSessions').entries({
                    ID: newID,
                    sessionName: sessionName,
                    inputType: 'AI_AGENT',
                    totalStandardTime: 0,
                    status: 'DRAFT',
                    sessionDate: new Date().toISOString(),
                    plant: '1001', // Default Plant
                    createdBy: 'vedant' // Default User
                });

                // Return a special signal to frontend
                return { response: `✅ Successfully created session: "${sessionName}". (Refresh to see it)` };
            }
        } catch (e) {
            // If JSON parse fails, it's just normal chat. Ignore error.
            console.log("Not a command, treating as chat.");
        }

        return { response: responseText };
    });
});