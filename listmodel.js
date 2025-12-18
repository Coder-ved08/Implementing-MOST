// list-models.js
require('dotenv').config();

async function checkModels() {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
        console.error("❌ No GEMINI_API_KEY found in .env");
        return;
    }

    console.log(`🔑 Checking Key: ${key.substring(0, 8)}...`);

    try {
        // Direct HTTP fetch to avoid library errors
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${key}`);
        const data = await response.json();

        if (data.error) {
            console.error("\n❌ API BLOCKED:");
            console.error(`   Code: ${data.error.code}`);
            console.error(`   Message: ${data.error.message}`);
            console.log("\n👇 FIX:");
            console.log("   The 'Generative Language API' is disabled.");
            console.log("   Enable it here: https://console.cloud.google.com/apis/library/generativelanguage.googleapis.com");
        } else {
            console.log("\n✅ SUCCESS! You have access to:");
            data.models.forEach(m => {
                if (m.name.includes('gemini')) console.log(`   - "${m.name.replace('models/', '')}"`);
            });
            console.log("\n👉 Pick one of these names and put it in service.js!");
        }
    } catch (err) {
        console.error("Network Error:", err);
    }
}

checkModels();