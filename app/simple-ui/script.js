const API_BASE = "/odata/v4/most";
let currentPlant = null, currentSessionId = "", sessionRows = [];
let recognition, isRecording = false, transcriptBuffer = "";
let stopwatchInterval, stepStartTime, isMeasuring = false, currentRowIndex = -1;

// --- 1. AUTHENTICATION (Simulated) ---
const VALID_CREDENTIALS = { "admin": "most123", "engineer": "mahindra2025" };

function login() {
    const u = document.getElementById('username').value.trim();
    const p = document.getElementById('password').value.trim();
    
    if (!VALID_CREDENTIALS[u] || VALID_CREDENTIALS[u] !== p) {
        return alert("Invalid Credentials.\nTry: admin / most123");
    }
    
    const plant = document.getElementById('plantSelect');
    currentPlant = { code: plant.value, name: plant.options[plant.selectedIndex].text };
    
    // Switch Views
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('mainHeader').style.display = 'flex';
    document.getElementById('mainApp').classList.remove('hidden');
    
    // Set Header Info
    document.getElementById('userDisplay').innerText = `${u} @ ${currentPlant.name}`;
    loadSessions();
}

function logout() { location.reload(); }

// --- 2. TAB SWITCHING ---
function switchMode(mode) {
    // Hide all panels
    ['panelRecord','panelManual','panelUpload','panelMeasure'].forEach(id => 
        document.getElementById(id).classList.add('hidden')
    );
    // Deactivate all tabs
    ['tabRecord','tabManual','tabUpload','tabMeasure'].forEach(id => 
        document.getElementById(id).classList.remove('active')
    );

    // Activate selected
    if(mode === 'RECORD') {
        document.getElementById('tabRecord').classList.add('active');
        document.getElementById('panelRecord').classList.remove('hidden');
    } else if(mode === 'MANUAL') {
        document.getElementById('tabManual').classList.add('active');
        document.getElementById('panelManual').classList.remove('hidden');
    } else if(mode === 'UPLOAD') {
        document.getElementById('tabUpload').classList.add('active');
        document.getElementById('panelUpload').classList.remove('hidden');
    } else if(mode === 'MEASURE') { 
        if(!sessionRows || sessionRows.length === 0) return alert("No data to measure. Create or record steps first.");
        document.getElementById('tabMeasure').classList.add('active');
        document.getElementById('panelMeasure').classList.remove('hidden');
        resetStopwatchUI(); 
    }
}

// --- 3. SESSION MANAGEMENT ---
async function loadSessions() {
    try {
        const res = await fetch(`${API_BASE}/Sessions?$filter=plant_code eq '${currentPlant.code}'&$orderby=createdAt desc`);
        const data = await res.json();
        const select = document.getElementById('sessionSelect');
        select.innerHTML = "";
        
        if (data.value && data.value.length > 0) {
            data.value.forEach(s => {
                const opt = document.createElement("option");
                opt.value = s.ID; 
                opt.text = s.title; 
                select.appendChild(opt);
            });
            // Select first one by default
            select.selectedIndex = 0; 
            currentSessionId = select.value; 
            loadRows();
        } else { 
            select.innerHTML = "<option>No Sessions</option>"; 
            currentSessionId = ""; 
            sessionRows = []; 
            renderRows(); 
        }
    } catch (e) { console.error("Load Error", e); }
}

function onSessionChange() {
    currentSessionId = document.getElementById('sessionSelect').value;
    loadRows();
}

async function createNewSession() {
    const title = prompt("New Session Name:");
    if (!title) return;
    await fetch(`${API_BASE}/Sessions`, { 
        method: 'POST', 
        headers: {'Content-Type': 'application/json'}, 
        body: JSON.stringify({ title: title, status: 'Draft', plant_code: currentPlant.code }) 
    });
    await loadSessions();
}

async function deleteSession() {
    if (!currentSessionId) return;
    if (!confirm("Delete this session and all its data?")) return;
    await fetch(`${API_BASE}/Sessions(${currentSessionId})`, { method: 'DELETE' });
    await loadSessions();
}

// --- 4. DATA LOADING & RENDERING ---
async function loadRows() {
    if (!currentSessionId) return;
    const res = await fetch(`${API_BASE}/RoutingRows?$filter=session_ID eq ${currentSessionId}&$orderby=createdAt asc`);
    const data = await res.json();
    sessionRows = data.value;
    renderRows();
}

function renderRows(activeIndex = -1) {
    const tbody = document.getElementById('tableBody');
    tbody.innerHTML = "";
    
    if(!sessionRows.length) {
        tbody.innerHTML = "<tr><td colspan='6' style='text-align:center; padding:20px; color:#888;'>No steps recorded yet.</td></tr>";
        return;
    }

    sessionRows.forEach((row, index) => {
        // Calculate Variance
        const variance = Number(row.actualTime) - Number(row.standardTime);
        const color = variance <= 0 ? "var(--green)" : "var(--red)";
        
        // Construct Code String
        let codeStr = "";
        if(row.moveType === 'Tool') {
            const tCode = row.tool_Code || 'T';
            codeStr = `A${row.param_A1_Index} B${row.param_B1_Index} G${row.param_G1_Index} ${tCode}${row.param_T_Index} ...`;
        } else {
            codeStr = `A${row.param_A1_Index} B${row.param_B1_Index} G${row.param_G1_Index} M${row.param_MAA_Index} X${row.param_XBB_Index} I${row.param_IPP_Index} A${row.param_AA_Index}`;
        }

        // Highlight Active Row Logic
        let bgStyle = "";
        if(index === activeIndex) bgStyle = "background:#e3f2fd; border-left: 4px solid var(--blue);";
        else if (row.actualTime > 0) bgStyle = "background:#fafffb;";

        tbody.innerHTML += `
            <tr style="${bgStyle}">
                <td><strong>${index+1}</strong></td>
                <td>${row.description}</td>
                <td><span class="badge badge-general">${codeStr}</span></td>
                <td>${row.standardTime}</td>
                <td>${row.actualTime > 0 ? row.actualTime : '-'}</td>
                <td style="color:${color}; font-weight:600;">
                    ${row.actualTime > 0 ? variance.toFixed(2) : '-'}
                </td>
            </tr>`;
    });
    
    // Auto-scroll to active row
    if(activeIndex > -1) {
        const rows = tbody.querySelectorAll('tr');
        if(rows[activeIndex]) rows[activeIndex].scrollIntoView({behavior: "smooth", block: "center"});
    }
}

// --- 5. VOICE LOGIC ("NEXT" Keyword) ---
function toggleRecording() {
    if (!currentSessionId) return alert("Select Session first.");
    
    if (!isRecording) {
        // Check Browser Support
        if (!('webkitSpeechRecognition' in window)) return alert("Browser does not support Speech API. Use Chrome/Edge.");
        
        recognition = new webkitSpeechRecognition();
        recognition.lang = 'en-US'; 
        recognition.continuous = true; 
        recognition.interimResults = true;
        
        transcriptBuffer = ""; // Reset buffer
        
        recognition.onstart = () => { 
            isRecording = true; 
            document.getElementById('btnRecord').classList.add('recording'); 
            document.getElementById('btnRecord').innerText = "⏹ Stop (Say 'Next' to separate)"; 
        };
        
        recognition.onresult = async (e) => {
            for (let i = e.resultIndex; i < e.results.length; ++i) {
                if (e.results[i].isFinal) {
                    const chunk = e.results[i][0].transcript.trim();
                    transcriptBuffer += " " + chunk;
                    
                    // Check for "Next"
                    if (/\bnext\b/i.test(transcriptBuffer)) {
                        const parts = transcriptBuffer.split(/\bnext\b/i);
                        const step = parts[0].trim();
                        
                        // Keep the part after 'next' for the next step
                        transcriptBuffer = parts.slice(1).join("next").trim();
                        
                        if(step.length > 2) {
                            document.getElementById('recordStatus').innerText = "Analyzing: " + step;
                            await sendToAI(step);
                        }
                    } else {
                        document.getElementById('recordStatus').innerText = "Hearing: " + transcriptBuffer;
                    }
                }
            }
        };
        
        recognition.start();
    } else {
        recognition.stop();
        isRecording = false;
        document.getElementById('btnRecord').classList.remove('recording');
        document.getElementById('btnRecord').innerText = "🎤 Record";
        
        // Flush remaining buffer
        if(transcriptBuffer.trim().length > 2) {
            sendToAI(transcriptBuffer);
        }
        document.getElementById('recordStatus').innerText = "Recording Stopped.";
    }
}

// --- 6. INPUT HANDLERS ---

// A. Send to Backend
async function sendToAI(text, act=0, file=null, mime=null) {
    try {
        await fetch(`${API_BASE}/analyzeStep`, { 
            method: 'POST', 
            headers: {'Content-Type': 'application/json'}, 
            body: JSON.stringify({ 
                sessionID: currentSessionId, 
                text: text, 
                actualTime: Number(act), 
                fileData: file, 
                mimeType: mime 
            }) 
        });
        loadRows();
    } catch(e) { console.error(e); alert("Analysis Failed"); }
}

// B. Manual Entry
async function processManualEntry() {
    const text = document.getElementById('manualInput').value;
    if(!text) return alert("Enter text description.");
    await sendToAI(text);
    document.getElementById('manualInput').value = "";
}

// C. File Upload (Word/Text/Audio)
async function processUpload() {
    const file = document.getElementById('fileInput').files[0];
    if(!file) return alert("Select a file first.");
    
    const ext = file.name.split('.').pop().toLowerCase();
    
    // 1. Text File
    if(ext === 'txt') {
        const text = await file.text();
        const lines = text.split(/\r?\n/).filter(line => line.trim() !== "");
        alert(`Found ${lines.length} lines. analyzing...`);
        for(const line of lines) await sendToAI(line);
        alert("Batch Analysis Complete.");
    } 
    // 2. Word Doc (using Mammoth)
    else if (ext === 'docx') {
        const arrayBuffer = await file.arrayBuffer();
        mammoth.extractRawText({ arrayBuffer: arrayBuffer })
            .then(async (result) => {
                const lines = result.value.split(/\r?\n/).filter(line => line.trim() !== "");
                for (const line of lines) await sendToAI(line);
                alert("Word Doc Analyzed.");
            })
            .catch(err => alert("Error reading Word file."));
    }
    // 3. Audio / PDF (Send Base64 to Gemini)
    else if (['mp3','wav','pdf'].includes(ext)) {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = async () => {
            const base64 = reader.result.split(',')[1];
            await sendToAI(null, 0, base64, file.type);
            alert("File sent to AI.");
        }
    } 
    else { alert("Unsupported file format."); }
}

// --- 7. STOPWATCH LOGIC ---
function resetStopwatchUI() { 
    isMeasuring = false; 
    clearInterval(stopwatchInterval); 
    document.getElementById('stopwatchDisplay').innerText="00.00"; 
    document.getElementById('btnMeasure').innerText="⏱️ Start"; 
    document.getElementById('btnMeasure').disabled=false; 
    renderRows(); 
}

async function handleStopwatchAction() {
    const btn = document.getElementById('btnMeasure');
    
    if (!isMeasuring) {
        // START
        isMeasuring = true; 
        currentRowIndex = 0; 
        stepStartTime = Date.now();
        
        stopwatchInterval = setInterval(() => { 
            document.getElementById('stopwatchDisplay').innerText = ((Date.now()-stepStartTime)/1000).toFixed(2); 
        }, 50);
        
        btn.innerText = "⏱️ Lap (Next Step)"; 
        renderRows(0); // Highlight first row
    } else {
        // LAP
        const dur = ((Date.now()-stepStartTime)/1000).toFixed(2);
        
        // Save current step time
        await fetch(`${API_BASE}/updateRowTime`, { 
            method: 'POST', 
            headers: {'Content-Type': 'application/json'}, 
            body: JSON.stringify({ rowID: sessionRows[currentRowIndex].ID, actualTime: Number(dur) }) 
        });
        
        // Update local data immediately for UI responsiveness
        sessionRows[currentRowIndex].actualTime = Number(dur);
        
        currentRowIndex++;
        
        if (currentRowIndex < sessionRows.length) { 
            // Move to next
            stepStartTime = Date.now(); 
            renderRows(currentRowIndex); 
        } else { 
            // FINISHED
            clearInterval(stopwatchInterval); 
            isMeasuring = false; 
            document.getElementById('stopwatchDisplay').innerText="Done"; 
            btn.innerText="✅ Measurement Complete"; 
            btn.disabled=true; 
            renderRows(); 
        }
    }
}

// --- 8. EXTRAS ---
async function syncToSAP() {
    if(!confirm("Sync calculated times to Mock S/4HANA?")) return;
    const res = await fetch(`${API_BASE}/syncToSAP`, { 
        method: 'POST', 
        headers: {'Content-Type': 'application/json'}, 
        body: JSON.stringify({ sessionID: currentSessionId }) 
    });
    const d = await res.json();
    alert(d.value);
}

function exportToExcel() {
    if(!sessionRows || sessionRows.length === 0) return alert("No data to export.");
    
    // Prepare Data
    const data = sessionRows.map((r,i) => ({ 
        "Seq": i+1, 
        "Description": r.description, 
        "MOST Code": r.moveType === 'Tool' ? `T${r.param_T_Index}...` : `A${r.param_A1_Index}...`,
        "Standard Time (s)": Number(r.standardTime), 
        "Actual Time (s)": Number(r.actualTime), 
        "Variance (s)": Number((r.actualTime-r.standardTime).toFixed(2)) 
    }));
    
    // Binary Write Fix
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, "MOST Analysis");
    
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: "application/octet-stream" });
    
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a"); 
    document.body.appendChild(a); 
    a.href = url; 
    a.download = `MOST_${currentSessionId.substring(0,6)}.xlsx`; 
    a.click();
    window.URL.revokeObjectURL(url);
}