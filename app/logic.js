// app/logic.js

let currentSessionID = null;
let isRecording = false;

// --- INIT ---
function initApp() {
    loadHistory();
}

// --- 1. SESSION MANAGEMENT ---

// Load list of past sessions for the sidebar
async function loadHistory() {
    const user = sessionStorage.getItem("most_user");
    const plant = sessionStorage.getItem("most_plant_code");
    
    try {
        // Fetch sessions created by this user in this plant
        const res = await fetch(`/odata/v4/catalog/WorkSessions?$filter=createdBy eq '${user}' and plant eq '${plant}'&$orderby=createdAt desc`);
        const data = await res.json();
        
        const listContainer = document.getElementById('historyList');
        listContainer.innerHTML = ''; // Clear list

        data.value.forEach(session => {
            const div = document.createElement('div');
            div.className = 'history-item';
            div.id = `sess-${session.ID}`;
            
            // Add 'active' class if this is the current session
            if(session.ID === currentSessionID) {
                div.classList.add('active');
            }

            // Escape transcript for safety
            const safeTranscript = (session.fullTranscript || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
            const safeName = (session.sessionName || 'Untitled').replace(/'/g, "\\'");

            div.innerHTML = `
                <div onclick="switchSession('${session.ID}', '${safeName}', '${safeTranscript}')" style="flex:1;">
                    <div>${session.sessionName || 'Untitled Session'}</div>
                    <span class="history-date">${new Date(session.createdAt).toLocaleString()}</span>
                </div>
                <button onclick="deleteSession('${session.ID}', event)" class="btn-delete-icon" title="Delete Session">🗑️</button>
            `;
            listContainer.appendChild(div);
        });
    } catch (e) {
        console.error("Failed to load history", e);
    }
}

async function createNewSession() {
    const user = sessionStorage.getItem("most_user");
    const plant = sessionStorage.getItem("most_plant_code");

    // 1. Ask User for Name
    const sessionName = prompt("Enter a Name for this Session (e.g., 'Door Assembly v1'):");
    if (!sessionName) return; // User cancelled

    const btn = document.querySelector('.btn-primary-action');
    const originalText = btn.innerText;
    btn.innerText = "Creating...";
    btn.disabled = true;

    try {
        // 2. Create in DB
        const res = await fetch('/odata/v4/catalog/WorkSessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sessionName: sessionName,
                inputType: 'AUDIO',
                fullTranscript: '',
                sessionDate: new Date().toISOString(),
                createdBy: user,
                plant: plant,
                status: 'DRAFT'
            })
        });

        if (!res.ok) throw new Error("Server error");
        const session = await res.json();
        
        // 3. Switch to this new session
        switchSession(session.ID, session.sessionName, "");
        
        // 4. Refresh List
        loadHistory();

    } catch (e) {
        alert("Failed to create session: " + e.message);
    } finally {
        btn.innerText = originalText;
        btn.disabled = false;
    }
}

// Switch context to a specific session (New or Old)
async function switchSession(id, name, transcript) {
    currentSessionID = id;
    
    // UI Updates
    document.getElementById('currentSessionTitle').innerText = name || "Untitled Session";
    document.getElementById('currentSessionIDDisplay').innerText = `ID: ${id}`;
    document.getElementById('transcriptBox').value = transcript || "";
    
    // Highlight in Sidebar
    document.querySelectorAll('.history-item').forEach(el => el.classList.remove('active'));
    const activeItem = document.getElementById(`sess-${id}`);
    if(activeItem) activeItem.classList.add('active');

    // Enable Inputs
    document.getElementById('inputSection').classList.remove('disabled-card');
    document.getElementById('transcriptBox').disabled = false;
    document.getElementById('btnRecord').disabled = false;
    document.getElementById('btnProcess').disabled = false;
    document.getElementById('fileInput').disabled = false;
    document.getElementById('btnUpload').disabled = false;

    // Load Existing Results (if any)
    const rowsRes = await fetch(`/odata/v4/catalog/SubTasks?$filter=parent_ID eq ${id}&$orderby=sequenceNo asc`);
    const rowsData = await rowsRes.json();
    
    if (rowsData.value.length > 0) {
        renderResults(rowsData.value);
    } else {
        document.getElementById('resultsBody').innerHTML = "";
        document.getElementById('resultsArea').style.display = "none";
        document.getElementById('totalTimeDisplay').innerText = "0.00s";
    }
}

// NEW: Delete Session
async function deleteSession(id, event) {
    // Stop the click from triggering "Switch Session"
    if(event) event.stopPropagation();

    if(!confirm("Are you sure you want to delete this session? This cannot be undone.")) return;

    try {
        const res = await fetch('/odata/v4/catalog/DeleteSession', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionID: id })
        });

        if(!res.ok) throw new Error("Delete failed");

        // If we deleted the ACTIVE session, reset the Workspace UI
        if(currentSessionID === id) {
            currentSessionID = null;
            document.getElementById('currentSessionTitle').innerText = "No Active Session";
            document.getElementById('currentSessionIDDisplay').innerText = "";
            document.getElementById('inputSection').classList.add('disabled-card');
            document.getElementById('transcriptBox').value = "";
            document.getElementById('transcriptBox').disabled = true;
            document.getElementById('resultsArea').style.display = 'none';
            // Removed references to 'sessionInfoBox' which caused the crash
        }

        // Refresh List (This handles the empty state correctly)
        loadHistory();

    } catch(e) {
        alert(e.message);
    }
}

// --- 2. ANALYSIS LOGIC ---
async function analyzeSession() {
    if (!currentSessionID) return alert("Please create/select a session first!");
    const text = document.getElementById('transcriptBox').value;
    if (!text || text.trim() === "") return alert("Please enter text!");

    const btn = document.getElementById('btnProcess');
    const originalText = btn.innerText;
    btn.innerText = "⏳ Analyzing...";
    btn.disabled = true;

    try {
        // Save Text
        await fetch(`/odata/v4/catalog/WorkSessions(${currentSessionID})`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fullTranscript: text })
        });

        // Run AI
        const res = await fetch('/odata/v4/catalog/AnalyzeSession', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionID: currentSessionID, fullTranscript: text })
        });

        if (!res.ok) throw new Error("Analysis failed");

        // Refresh Results
        const rowsRes = await fetch(`/odata/v4/catalog/SubTasks?$filter=parent_ID eq ${currentSessionID}&$orderby=sequenceNo asc`);
        const rowsData = await rowsRes.json();
        renderResults(rowsData.value);

    } catch (e) {
        alert(e.message);
    } finally {
        btn.innerText = originalText;
        btn.disabled = false;
    }
}

// --- 3. RENDER RESULTS ---
function renderResults(items) {
    const tbody = document.getElementById('resultsBody');
    tbody.innerHTML = '';
    let total = 0;

    items.forEach(item => {
        const tr = document.createElement('tr');
        let niceCode = "";
        try {
            const i = JSON.parse(item.parameterIndices);
            const val = (k) => (i[k] !== undefined ? i[k] : 0);

            if(item.moveType==='T') niceCode = `A${val('A1')} B${val('B1')} G${val('G1')} A${val('A2')} B${val('B2')} P${val('P1')} <b style="color:#c62828">T${val('T')}</b> A${val('A3')} B${val('B3')} P${val('P2')} A${val('A4')}`;
            else if(item.moveType==='C') niceCode = `A${val('A1')} B${val('B1')} G${val('G')} <b style="color:#1565c0">M${val('M')} X${val('X')} I${val('I')}</b> A${val('A2')}`;
            else niceCode = `A${val('A1')} B${val('B1')} G${val('G')} A${val('A2')} B${val('B2')} P${val('P')} A${val('A3')}`;
        } catch(e) { niceCode = "Error"; }

        tr.innerHTML = `<td>${item.sequenceNo}</td><td>${item.description}</td><td><span class="badge-${item.moveType}">${item.moveType}</span></td><td class="code-text">${niceCode}</td><td>${item.totalTMU}</td><td><b>${item.standardSeconds.toFixed(2)}</b></td>`;
        tbody.appendChild(tr);
        total += parseFloat(item.standardSeconds);
    });

    document.getElementById('totalTimeDisplay').innerText = total.toFixed(2) + "s";
    document.getElementById('resultsArea').style.display = 'block';
}

// --- 4. EXPORT & SYNC ---
function exportToExcel() {
    const table = document.getElementById("resultsTable");
    const wb = XLSX.utils.table_to_book(table, {sheet: "Analysis"});
    XLSX.writeFile(wb, `Analysis_${currentSessionID}.xlsx`);
}

// --- 5. SYNC TO HANA & VIEW REPLICA ---

function syncToHANA() {
    if(!currentSessionID) return alert("No active session to sync.");
    
    // Open Simulator Modal
    document.getElementById('hanaModal').style.display = 'flex';
    document.getElementById('step2').style.opacity = '0.5';
    document.getElementById('step3').style.opacity = '0.5';
    document.getElementById('jsonPayloadDisplay').innerText = "Waiting for initiation...";
    document.getElementById('transmissionStatus').className = "status-badge pending";
    document.getElementById('transmissionStatus').innerText = "Pending";
    document.getElementById('btnStartSync').disabled = false;
    document.getElementById('btnStartSync').innerText = "🚀 Transmit Data";
}

// 2. Close Modal
function closeModal() {
    document.getElementById('hanaModal').style.display = 'none';
}
async function startIntegration() {
    const btn = document.getElementById('btnStartSync');
    btn.disabled = true;
    btn.innerText = "⏳ Processing...";

    // PHASE 1: Visual Payload Construction
    document.getElementById('step2').style.opacity = '1';
    
    const timeText = document.getElementById('totalTimeDisplay').innerText; 
    const totalSeconds = parseFloat(timeText);
    
    // S4 Payload (Visual)
    const s4Payload = {
        "d": {
            "OrderID": "AUTO_GEN",
            "Plant": sessionStorage.getItem("most_plant_code") || "1001",
            "StandardValue": totalSeconds, 
            "Unit": "S",
            "PostingDate": new Date().toISOString().split('T')[0],
            "Ref": `Session ${currentSessionID.substring(0,4)}`
        }
    };
    document.getElementById('jsonPayloadDisplay').innerText = JSON.stringify(s4Payload, null, 2);
    await new Promise(r => setTimeout(r, 1000));

    // PHASE 2: Real Database Insert
    document.getElementById('step3').style.opacity = '1';
    
    try {
        const res = await fetch('/odata/v4/catalog/SyncToHANA', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ sessionID: currentSessionID })
        });
        
        await new Promise(r => setTimeout(r, 1000)); // Latency Sim

        // Success
        document.getElementById('transmissionStatus').className = "status-badge success";
        document.getElementById('transmissionStatus').innerText = "✅ 201 Created - Saved to S4HANA_Confirmations";
        btn.innerText = "✅ Sync Complete";
        
        setTimeout(() => {
            closeModal();
            // NEW: Auto-Load the ERP Table to show the data!
            loadERPData(); 
        }, 1500);

    } catch(e) {
        alert("Sync Error: " + e.message);
        btn.disabled = false;
    }
}

// --- NEW: FETCH & RENDER REPLICA TABLE ---
async function loadERPData() {
    try {
        // Fetch only the latest 5 records for demo purposes
        const res = await fetch('/odata/v4/catalog/S4HANA_Confirmations?$orderby=createdAt desc&$top=5');
        const data = await res.json();

        const tbody = document.getElementById('erpBody');
        tbody.innerHTML = '';

        data.value.forEach(row => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><b>${row.ConfirmationID}</b></td>
                <td>${row.OrderID}</td>
                <td>${row.Plant}</td>
                <td>${row.WorkCenter}</td>
                <td>${row.ActivityType}</td>
                <td>${row.YieldQty}</td>
                <td style="color:#D71920; font-weight:bold;">${row.StandardValue}</td>
                <td>${row.Unit}</td>
                <td>${row.PostingDate}</td>
            `;
            tbody.appendChild(tr);
        });

        // Show the Section
        document.getElementById('erpDataSection').style.display = 'block';
        // Scroll to it
        document.getElementById('erpDataSection').scrollIntoView({ behavior: 'smooth' });

    } catch(e) {
        console.error("Failed to load ERP data", e);
    }
}

function closeErpView() {
    document.getElementById('erpDataSection').style.display = 'none';
}

// 3. Run the Simulation Sequence
async function startIntegration() {
    const btn = document.getElementById('btnStartSync');
    btn.disabled = true;
    btn.innerText = "⏳ Processing...";

    // PHASE 1: Generate Payload (Visual Only)
    document.getElementById('step2').style.opacity = '1';
    
    // Get total time to show in payload
    const timeText = document.getElementById('totalTimeDisplay').innerText; // e.g., "12.50s"
    const totalSeconds = parseFloat(timeText);
    
    // Construct a REALISTIC S/4HANA OData Payload
    const s4Payload = {
        "d": {
            "OrderID": "10049210",
            "Operation": "0010",
            "WorkCenter": "PUNE-ASM-01",
            "Plant": sessionStorage.getItem("most_plant_code") || "1001",
            "ConfActivityType": "LABOR_MOST",
            "Yield": 1,
            "StandardValue": totalSeconds, 
            "Unit": "S",
            "PostingDate": new Date().toISOString().split('T')[0],
            "ConfirmationText": `MOST Analysis via Gemini AI (Session ${currentSessionID.substring(0,4)})`
        }
    };

    // Typewriter effect for JSON
    document.getElementById('jsonPayloadDisplay').innerText = JSON.stringify(s4Payload, null, 2);
    
    // Wait 1.5 seconds to simulate processing
    await new Promise(r => setTimeout(r, 1500));

    // PHASE 2: Transmit to Backend (Real DB Save) & Simulate S/4 Response
    document.getElementById('step3').style.opacity = '1';
    
    try {
        // Actually save to our local "MockHANA" table so we have a record
        const res = await fetch('/odata/v4/catalog/SyncToHANA', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ sessionID: currentSessionID })
        });
        
        // Simulate Network Latency
        await new Promise(r => setTimeout(r, 1500));

        // Success State
        document.getElementById('transmissionStatus').className = "status-badge success";
        document.getElementById('transmissionStatus').innerText = "✅ 201 Created - Confirmation 4000029 Saved";
        
        btn.innerText = "✅ Sync Complete";
        
        // Auto Close after 2s
        setTimeout(() => {
            closeModal();
            alert("Successfully integrated with S/4HANA Cloud (Simulation).");
        }, 2000);

    } catch(e) {
        alert("Sync Error: " + e.message);
        btn.disabled = false;
    }
}

// --- 5. UTILITIES ---
function doLogout() { sessionStorage.clear(); window.location.href = "login.html"; }

function switchTab(mode) {
    document.getElementById('tab-live').style.display = mode==='live'?'block':'none';
    document.getElementById('tab-upload').style.display = mode==='upload'?'block':'none';
    document.getElementById('tabBtnLive').className = mode==='live'?'tab active':'tab';
    document.getElementById('tabBtnUpload').className = mode==='upload'?'tab active':'tab';
}

function handleFileUpload() {
    const file = document.getElementById('fileInput').files[0];
    if (!file) return alert("Select a file");
    
    const reader = new FileReader();
    reader.onload = function(e) {
        document.getElementById('transcriptBox').value = e.target.result;
    };
    reader.readAsText(file);
}

// --- 6. SPEECH ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recognition = SpeechRecognition ? new SpeechRecognition() : null;
if(recognition) {
    recognition.continuous = true; recognition.interimResults = true;
    recognition.onresult = (e) => {
        let final = "";
        for(let i=e.resultIndex; i<e.results.length; ++i) if(e.results[i].isFinal) final += e.results[i][0].transcript + ". ";
        if(final) document.getElementById('transcriptBox').value += final;
    }
}
function toggleRecord() {
    if(!recognition) return alert("Not supported");
    const btn = document.getElementById('btnRecord');
    if(!isRecording) { recognition.start(); isRecording=true; btn.innerText="🛑 Stop Recording"; btn.style.backgroundColor="#c62828"; btn.style.color="white"; }
    else { recognition.stop(); isRecording=false; btn.innerText="Start Recording"; btn.style.backgroundColor=""; btn.style.color=""; }
}

// ... existing logic ...

// --- 6. AI COPILOT LOGIC (FIXED) ---

function toggleChat() {
    const chatWin = document.getElementById('copilotWindow');
    const btn = document.getElementById('copilotTrigger');
    
    if (chatWin.style.display === 'none') {
        chatWin.style.display = 'flex';
        btn.style.transform = 'scale(0)'; 
        scrollToBottom();
    } else {
        chatWin.style.display = 'none';
        btn.style.transform = 'scale(1)'; 
    }
}

async function sendChat() {
    const input = document.getElementById('chatInput');
    const text = input.value.trim();
    if (!text) return;
    
    if (!currentSessionID) {
        addMessageToChat('Copilot', "⚠️ Please create or open a session first so I can see your data.");
        return;
    }

    // 1. Add User Message (Red, Right)
    addMessageToChat('You', text);
    input.value = '';

    // 2. Add Loading Bubble (White, Left) & Save its ID
    const loadingId = addMessageToChat('Copilot', 'Thinking...');

    // ... inside sendChat() function ...

    try {
        const response = await fetch('/odata/v4/catalog/AskCopilot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionID: currentSessionID || null, userQuery: text }) // Handle null sessionID
        });
        
        const data = await response.json();
        const aiText = data.response || data.value?.response || "I couldn't process that.";
        
        // Update Chat Bubble
        updateMessage(loadingId, aiText);

        // NEW: AUTO-REFRESH TRIGGER
        // If the AI says it created something, refresh the sidebar immediately
        if (aiText.includes("✅ Successfully created session")) {
            loadSessions(); // This function refreshes the sidebar list
        }

    } catch (e) {
        updateMessage(loadingId, "Error: " + e.message);
    }
    
}

function addMessageToChat(sender, text) {
    const history = document.getElementById('chatHistory');
    const div = document.createElement('div');
    const msgId = 'msg_' + Date.now();
    div.id = msgId;
    
    const isUser = sender === 'You';
    
    // STYLE FIX: Ensure Bot messages are always White/Left
    div.style.cssText = `
        margin-bottom: 10px; 
        padding: 10px 14px; 
        border-radius: 12px; 
        max-width: 80%; 
        font-size: 13px;
        line-height: 1.4;
        align-self: ${isUser ? 'flex-end' : 'flex-start'};
        margin-left: ${isUser ? 'auto' : '0'};
        margin-right: ${isUser ? '0' : 'auto'};
        background: ${isUser ? '#D71920' : '#f0f0f0'}; 
        color: ${isUser ? 'white' : '#333'};
        border-bottom-${isUser ? 'right' : 'left'}-radius: 2px;
        box-shadow: 0 1px 2px rgba(0,0,0,0.1);
    `;
    div.innerText = text; 
    history.appendChild(div);
    scrollToBottom();
    return msgId;
}

function updateMessage(id, newText) {
    const div = document.getElementById(id);
    if(div) {
        div.innerText = newText;
        // Keep the "Bot" styling (White/Left)
        scrollToBottom();
    } else {
        // Fallback if ID not found
        addMessageToChat('Copilot', newText);
    }
}

function scrollToBottom() {
    const history = document.getElementById('chatHistory');
    history.scrollTop = history.scrollHeight;
}