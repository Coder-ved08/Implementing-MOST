// list-models.js
require('dotenv').config();

async function checkModels() {
    // 1. Get Key from .env (Use GROQ_API_KEY instead of GEMINI_API_KEY)
    const key = process.env.GEMINI_API_KEY; 
    
    if (!key) {
        console.error("❌ No GROQ_API_KEY found in .env");
        console.log("👉 Make sure your .env file has: GROQ_API_KEY=gsk_...");
        return;
    }

    console.log(`🔑 Checking Key: ${key.substring(0, 10)}...`);

    try {
        // 2. Fetch models from Groq API
        const response = await fetch("https://api.groq.com/openai/v1/models", {
            method: "GET",
            headers: {
                "Authorization": `Bearer ${key}`,
                "Content-Type": "application/json"
            }
        });

        const data = await response.json();

        // 3. Handle Errors
        if (data.error) {
            console.error("\n❌ API ERROR:");
            console.error(`   Type: ${data.error.type}`);
            console.error(`   Message: ${data.error.message}`);
        } else {
            // 4. Success - List Models
            console.log("\n✅ SUCCESS! You have access to these Groq models:");
            
            // Sort nicely by ID
            const models = data.data.sort((a, b) => a.id.localeCompare(b.id));

            models.forEach(m => {
                console.log(`   - "${m.id}"`); // e.g., "llama3-8b-8192"
            });

            console.log("\n👉 Pick one of these names (e.g., 'llama3-70b-8192') and put it in your service.js!");
        }
    } catch (err) {
        console.error("Network Error:", err);
    }
}

checkModels();