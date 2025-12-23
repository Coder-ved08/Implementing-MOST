const cds = require('@sap/cds');
const Groq = require('groq-sdk'); // Switch to Groq
require('dotenv').config();

module.exports = cds.service.impl(async function() {
    
    // Initialize Groq AI
    // Make sure GROQ_API_KEY is in your .env file
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

    // --- ACTION 1: ANALYZE SESSION ---
    this.on('AnalyzeSession', async (req) => {
        const { sessionID, fullTranscript } = req.data;
        
        // 1. Construct the System Prompt
        const systemPrompt = `
            You are an Expert Industrial Engineer specialized in BasicMOST.
            
            CRITICAL OUTPUT RULES:
            1. Analyze the user's operation description.
            2. Auto-correct phonetic errors (e.g., "Rich grapes" -> "Reach grasp").
            3. Break it down into sub-tasks.
            4. For each task, identify the Move Type: "General Move", "Controlled Move", or "Tool Use".
            5. Calculate the MOST Code (e.g., A1 B0 G1...).
            6. Return ONLY a valid JSON array. Do not write any text before or after the JSON.
            
            JSON Structure:
            [
              { 
                "step": 1, 
                "description": "Corrected description", 
                "moveType": "General Move", 
                "code": "A1 B0 G1 A1 B0 P1 A0", 
                "tmu": 10, 
                "seconds": 0.36 
              }
            ]
        `;

        try {
            // 2. Call Groq AI
            const completion = await groq.chat.completions.create({
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: `Analyze this: "${fullTranscript}"` }
                ],
                model: "llama-3.1-8b-instant", // Your Groq Model
                temperature: 0.1 // Low temperature for consistent JSON
            });

            const responseText = completion.choices[0]?.message?.content || "[]";

            // 3. Parse JSON Output
            // Clean up any markdown code blocks the AI might add
            const jsonStr = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
            const analysis = JSON.parse(jsonStr);

            // 4. Save to Database
            const tx = cds.transaction(req);
            let totalTime = 0;

            // Clear old tasks first
            await tx.run(DELETE.from('sap.most.poc.SubTasks').where({ parent_ID: sessionID }));

            for (const item of analysis) {
                totalTime += item.seconds;
                await tx.run(INSERT.into('sap.most.poc.SubTasks').entries({
                    parent_ID: sessionID,
                    sequenceNo: item.step,
                    description: item.description, 
                    moveType: item.moveType || "General Move",
                    variant: item.code,
                    totalTMU: item.tmu,
                    standardSeconds: item.seconds,
                    aiReasoning: "AI Calculated"
                }));
            }

            // Update Parent Session
            await tx.run(UPDATE('sap.most.poc.WorkSessions')
                .set({ totalStandardTime: totalTime, fullTranscript: fullTranscript })
                .where({ ID: sessionID }));

            return { status: "Success", processedItems: analysis.length };

        } catch (error) {
            console.error("Groq AI Error:", error);
            // Log the raw response if parsing failed to help debug
            return req.error(500, "AI Analysis failed. Check logs.");
        }
    });

    // --- ACTION 2: SYNC TO S/4HANA (SIMULATION) ---
    this.on('SyncToHANA', async (req) => {
        const { sessionID } = req.data;
        
        const session = await SELECT.one.from('sap.most.poc.WorkSessions').where({ ID: sessionID });
        if (!session) return req.error(404, "Session not found");

        const randomConfID = "000" + Math.floor(10000 + Math.random() * 90000);
        const randomOrderID = "100" + Math.floor(10000 + Math.random() * 90000);

        const hanaEntry = {
            ConfirmationID: randomConfID,
            OrderID: randomOrderID,
            Operation: "0010",
            WorkCenter: "ASM-01",
            Plant: session.plant || "1001",
            ActivityType: "LABOR_MOST",
            YieldQty: 1.000,
            StandardValue: session.totalStandardTime,
            Unit: "S",
            PostingDate: new Date().toISOString().split('T')[0],
            HeaderText: `MOST Analysis: ${session.sessionName}`
        };

        const tx = cds.transaction(req);
        await tx.run(INSERT.into('sap.most.poc.S4HANA_Confirmations').entries(hanaEntry));
        await tx.run(UPDATE('sap.most.poc.WorkSessions').set({ status: 'SYNCED' }).where({ ID: sessionID }));

        return { status: "Success", syncedCount: 1 };
    });

    // --- ACTION 3: AI COPILOT (AGENT) ---
    this.on('AskCopilot', async (req) => {
        const { sessionID, userQuery } = req.data;
        
        // 1. Fetch Context
        let contextData = "No active session.";
        if (sessionID) {
            const session = await SELECT.one.from('sap.most.poc.WorkSessions').where({ ID: sessionID });
            if (session) {
                const tasks = await SELECT.from('sap.most.poc.SubTasks').where({ parent_ID: sessionID });
                contextData = JSON.stringify({
                    currentSession: session.sessionName,
                    steps: tasks.map(t => ({ step: t.sequenceNo, desc: t.description, code: t.variant }))
                });
            }
        }

        // 2. Build System Prompt
        const systemPrompt = `
            You are an AI Agent for Mahindra & Mahindra.
            
            CONTEXT:
            ${contextData}

            INSTRUCTIONS:
            - Analyze the user's intent.
            - If they want to CREATE a session, return STRICT JSON: {"action": "CREATE_SESSION", "name": "Name"}
            - Otherwise, answer the question helpfully in plain text.
        `;

        try {
            // 3. Call Groq AI
            const completion = await groq.chat.completions.create({
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userQuery }
                ],
                model: "llama-3.1-8b-instant"
            });

            let responseText = completion.choices[0]?.message?.content || "";

            // 4. Command Interpreter
            const cleanJson = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
            if (cleanJson.startsWith('{') && cleanJson.includes('"action": "CREATE_SESSION"')) {
                const command = JSON.parse(cleanJson);
                
                const newID = cds.utils.uuid();
                const sessionName = command.name || "AI Session";
                
                const tx = cds.transaction(req);
                await tx.run(INSERT.into('sap.most.poc.WorkSessions').entries({
                    ID: newID,
                    sessionName: sessionName,
                    inputType: 'AI_AGENT',
                    totalStandardTime: 0,
                    status: 'DRAFT',
                    sessionDate: new Date().toISOString(),
                    plant: '1001',
                    createdBy: 'AI'
                }));

                return { response: `✅ Successfully created session: "${sessionName}". (Refreshed)` };
            }
            
            return { response: responseText };

        } catch (e) {
            console.error("Copilot Error:", e);
            return { response: "I'm having trouble connecting to Groq right now. Please try again." };
        }
    });

    // --- ACTION 4: DELETE SESSION ---
    this.on('DeleteSession', async (req) => {
        const { sessionID } = req.data;
        const tx = cds.transaction(req);
        await tx.run(DELETE.from('sap.most.poc.SubTasks').where({ parent_ID: sessionID }));
        await tx.run(DELETE.from('sap.most.poc.WorkSessions').where({ ID: sessionID }));
        return { status: "Deleted" };
    });
});