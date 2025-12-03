const cds = require('@sap/cds');
const axios = require('axios');
require('dotenv').config();

module.exports = cds.service.impl(async function() {
    const { Sessions, RoutingRows, S4Routings } = this.entities;

    // --- 1. ANALYZE STEP (CALIBRATED) ---
    this.on('analyzeStep', async (req) => {
        const { sessionID, text, actualTime, fileData, mimeType } = req.data;
        const apiKey = process.env.GEMINI_API_KEY;

        // SYSTEM PROMPT WITH MAHINDRA RULES
        const systemPrompt = `
            You are a Senior Industrial Engineer at Mahindra. 
            Calculate MOST Analysis using STRICT PLANT RULES.

            RULE 1: WALKING (Parameter A)
            - Formula: Index = (Number of Steps) * 2
            - If audio is unclear (e.g. "three four steps"), pick the MAX number.
            - "Walk 3 steps" -> A6
            - "Walk 6 steps" -> A12

            RULE 2: CONTROLLED MOVES (Parameter M)
            - Trigger: "Lever", "Crank", "Push", "Pull", "Button", "Switch".
            - Button/Switch -> M1
            - Lever/Crank -> M3

            RULE 3: TOOL USE (Parameter T)
            - Trigger: "Tighten", "Loosen", "Cut", "Slice", "Scan".
            - "Tighten/Loosen" -> T3 per action.
            - "Scan" -> T6.
            - "Slice/Cut" -> C3.

            INPUT TEXT: "${text || ''}"

            OUTPUT JSON ONLY:
            {
                "moveType": "General", // or "Tool"
                "description": "${text ? text.substring(0, 80) : 'Analyzed Step'}",
                "param_A1_Index": 0, "param_B1_Index": 0, "param_G1_Index": 0, 
                "param_MAA_Index": 0, "param_XBB_Index": 0, "param_IPP_Index": 0, 
                "param_AA_Index": 0,
                "tool_Code": "", "param_T_Index": 0,
                "param_ToolA2_Index": 0, "param_ToolB2_Index": 0, 
                "param_ToolP2_Index": 0, "param_ToolA3_Index": 0
            }
        `;

        const parts = [{ text: systemPrompt }];
        if (fileData && mimeType) {
            parts.push({ inline_data: { mime_type: mimeType, data: fileData } });
        }

        try {
            const response = await axios.post(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
                { contents: [{ parts: parts }] }
            );

            const aiRawText = response.data.candidates[0].content.parts[0].text;
            const cleanJson = aiRawText.replace(/```json/g, '').replace(/```/g, '').trim();
            const mostData = JSON.parse(cleanJson);

            // Calculate TMU
            let totalIndex = 0;
            if (mostData.moveType === 'Tool') {
                totalIndex = (mostData.param_A1_Index||0) + (mostData.param_B1_Index||0) + (mostData.param_G1_Index||0) + (mostData.param_T_Index||0) + (mostData.param_ToolA2_Index||0) + (mostData.param_ToolB2_Index||0) + (mostData.param_ToolP2_Index||0) + (mostData.param_ToolA3_Index||0);
            } else {
                totalIndex = (mostData.param_A1_Index||0) + (mostData.param_B1_Index||0) + (mostData.param_G1_Index||0) + (mostData.param_MAA_Index||0) + (mostData.param_XBB_Index||0) + (mostData.param_IPP_Index||0) + (mostData.param_AA_Index||0);
            }
            const tmu = totalIndex * 10;
            const standardTime = tmu * 0.036;

            await INSERT.into(RoutingRows).entries({
                session_ID: sessionID,
                description: mostData.description,
                moveType: mostData.moveType,
                actualTime: actualTime || 0,
                standardTime: standardTime,
                variance: (actualTime || 0) - standardTime,
                param_A1_Index: mostData.param_A1_Index, param_B1_Index: mostData.param_B1_Index, param_G1_Index: mostData.param_G1_Index, param_MAA_Index: mostData.param_MAA_Index, param_XBB_Index: mostData.param_XBB_Index, param_IPP_Index: mostData.param_IPP_Index, param_AA_Index: mostData.param_AA_Index,
                tool_Code: mostData.tool_Code, param_T_Index: mostData.param_T_Index, param_ToolA2_Index: mostData.param_ToolA2_Index, param_ToolB2_Index: mostData.param_ToolB2_Index, param_ToolP2_Index: mostData.param_ToolP2_Index, param_ToolA3_Index: mostData.param_ToolA3_Index,
                workContentTime: tmu
            });
            return "Success";
        } catch (error) {
            console.error("AI Error:", error.message);
            req.error(500, "AI Analysis Failed");
        }
    });

    // --- 2. UPDATE TIME ---
    this.on('updateRowTime', async (req) => {
        const { rowID, actualTime } = req.data;
        const row = await SELECT.one.from(RoutingRows).where({ ID: rowID });
        await UPDATE(RoutingRows).set({
            actualTime: actualTime,
            variance: Number(actualTime) - Number(row.standardTime)
        }).where({ ID: rowID });
        return "Updated";
    });

    // --- 3. SYNC SAP ---
    this.on('syncToSAP', async (req) => {
        const { sessionID } = req.data;
        const session = await SELECT.one.from(Sessions).where({ ID: sessionID });
        const rows = await SELECT.from(RoutingRows).where({ session_ID: sessionID });
        let total = 0;
        rows.forEach(r => total += Number(r.standardTime));
        await UPSERT.into(S4Routings).entries({
            routingGroup: "RT-GRP-01", counter: "1", material: "SUV_XUV700",
            plant: session.plant_code || "1001", laborTime: total
        });
        return `Synced! Total Time: ${total.toFixed(2)}s`;
    });
});