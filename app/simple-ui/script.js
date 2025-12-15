const API_BASE = "/odata/v4/most";
let currentPlant = null, currentSessionId = "", sessionRows = [];
let recognition, isRecording = false, transcriptBuffer = "";
let stopwatchInterval, stepStartTime, isMeasuring = false, currentRowIndex = -1;

const VALID_CREDENTIALS = { "admin": "most123", "engineer": "mahindra2025" };

// --- HELPER: DELAY TIMER (Crucial for fixing Error 429) ---
const delay = ms => new Promise(res => setTimeout(res, ms));

function login() {
    const u = document.getElementById('username').value.trim();
    const p = document.getElementById('password').value.trim();
    if (!VALID_CREDENTIALS[u] || VALID_CREDENTIALS[u] !== p) return alert("Invalid Credentials.");
    const plant = document.getElementById('plantSelect');
    currentPlant = { code: plant.value, name: plant.options[plant.selectedIndex].text };
    document.getElementById('loginScreen').style.display = 'none';
    document.getElementById('mainHeader').style.display = 'flex';
    document.getElementById('mainApp').classList.remove('hidden');
    document.getElementById('userDisplay').innerText = `${u} @ ${currentPlant.name}`;
    loadSessions();
}
function logout() { location.reload(); }

function switchMode(mode) {
    ['panelRecord','panelManual','panelUpload','panelMeasure'].forEach(id => document.getElementById(id).classList.add('hidden'));
    ['tabRecord','tabManual','tabUpload','tabMeasure'].forEach(id => document.getElementById(id).classList.remove('active'));
    if(mode === 'RECORD') { document.getElementById('tabRecord').classList.add('active'); document.getElementById('panelRecord').classList.remove('hidden'); }
    else if(mode === 'MANUAL') { document.getElementById('tabManual').classList.add('active'); document.getElementById('panelManual').classList.remove('hidden'); }
    else if(mode === 'UPLOAD') { document.getElementById('tabUpload').classList.add('active'); document.getElementById('panelUpload').classList.remove('hidden'); }
    else if(mode === 'MEASURE') { 
        if(sessionRows.length===0) return alert("No data.");
        document.getElementById('tabMeasure').classList.add('active'); document.getElementById('panelMeasure').classList.remove('hidden'); resetStopwatchUI(); 
    }
}

async function loadSessions() {
    const res = await fetch(`${API_BASE}/Sessions?$filter=plant_code eq '${currentPlant.code}'&$orderby=createdAt desc`);
    const data = await res.json();
    const select = document.getElementById('sessionSelect');
    select.innerHTML = "";
    if (data.value.length > 0) {
        data.value.forEach(s => {
            const opt = document.createElement("option");
            opt.value = s.ID; opt.text = s.title; select.appendChild(opt);
        });
        select.selectedIndex = 0; currentSessionId = select.value; loadRows();
    } else { select.innerHTML = "<option>No Sessions</option>"; currentSessionId = ""; sessionRows = []; renderRows(); }
}
function onSessionChange() { currentSessionId = document.getElementById('sessionSelect').value; loadRows(); }

async function createNewSession() {
    const title = prompt("New Session Name:");
    if (!title) return;
    await fetch(`${API_BASE}/Sessions`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ title: title, status: 'Draft', plant_code: currentPlant.code }) });
    await loadSessions();
}

async function deleteSession() {
    if (!currentSessionId) return;
    if (!confirm("Delete?")) return;
    await fetch(`${API_BASE}/Sessions(${currentSessionId})`, { method: 'DELETE' });
    await loadSessions();
}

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
    sessionRows.forEach((row, index) => {
        const variance = row.actualTime - row.standardTime;
        const color = variance <= 0 ? "green" : "red";
        let codeStr = row.moveType === 'Tool' ? `T${row.param_T_Index}...` : `A${row.param_A1_Index} B${row.param_B1_Index}...`;
        tbody.innerHTML += `
            <tr style="${index===activeIndex ? 'background:#e3f2fd':''}">
                <td>${index+1}</td>
                <td>${row.description}</td>
                <td><span class="badge badge-general">${codeStr}</span></td>
                <td>${row.standardTime}s</td>
                <td>${row.actualTime||'-'}</td>
                <td style="color:${color}">${row.actualTime ? variance.toFixed(2)+'s' : '-'}</td>
            </tr>`;
    });
}

function toggleRecording() {
    if (!currentSessionId) return alert("Select Session.");
    if (!isRecording) {
        if (!('webkitSpeechRecognition' in window)) return alert("Browser not supported.");
        recognition = new webkitSpeechRecognition();
        recognition.lang = 'en-US'; recognition.continuous = true; recognition.interimResults = true;
        transcriptBuffer = "";
        recognition.onstart = () => { isRecording=true; document.getElementById('btnRecord').classList.add('recording'); document.getElementById('btnRecord').innerText = "⏹ Stop (Say 'Next')"; };
        recognition.onresult = async (e) => {
            for (let i = e.resultIndex; i < e.results.length; ++i) {
                if (e.results[i].isFinal) {
                    const chunk = e.results[i][0].transcript.trim();
                    transcriptBuffer += " " + chunk;
                    if (/\bnext\b/i.test(transcriptBuffer)) {
                        const parts = transcriptBuffer.split(/\bnext\b/i);
                        const step = parts[0].trim();
                        transcriptBuffer = parts.slice(1).join("next").trim();
                        if(step) await sendToAI(step);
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
        if(transcriptBuffer.trim()) sendToAI(transcriptBuffer);
    }
}

async function sendToAI(text, act=0, file=null, mime=null) {
    const payload = { 
        sessionID: currentSessionId, 
        text: text, 
        actualTime: Number(act), 
        fileData: file, 
        mimeType: mime 
    };

    try {
        let res = await fetch(`${API_BASE}/analyzeStep`, { 
            method: 'POST', 
            headers: {'Content-Type': 'application/json'}, 
            body: JSON.stringify(payload) 
        });

        // RETRY LOGIC: If rate limited (429) or Server Error (500), wait and try once more
        if (!res.ok) {
            console.warn("API Error, Retrying in 10s...", res.status);
            await delay(10000); // 10s cooldown
            res = await fetch(`${API_BASE}/analyzeStep`, { 
                method: 'POST', 
                headers: {'Content-Type': 'application/json'}, 
                body: JSON.stringify(payload) 
            });
        }

        if(!res.ok) throw new Error("API Limit Reached or Analysis Failed");
        loadRows();
    } catch(e) {
        console.error(e);
        // We log it but continue so batch processing doesn't completely stop
    }
}

async function processManualEntry() {
    const text = document.getElementById('manualInput').value;
    if(!text) return alert("Enter text");
    await sendToAI(text);
    document.getElementById('manualInput').value = "";
}

// --- FIXED UPLOAD LOGIC WITH DELAY ---
async function processUpload() {
    const file = document.getElementById('fileInput').files[0];
    if(!file) return alert("Select File");
    const ext = file.name.split('.').pop().toLowerCase();
    
    if(ext === 'txt') {
        const text = await file.text();
        const lines = text.split(/\r?\n/).filter(line => line.trim() !== "");
        alert(`Found ${lines.length} lines. Analyzing with 6s delay to ensure accuracy...`);
        
        // Loop with 6-second delay (Safe for Free Tier)
        for(const line of lines) {
            await sendToAI(line);
            await delay(6000); // WAIT 6 SECONDS before next line
        }
        alert("Done!");
    } else if (ext === 'docx') {
        const arrayBuffer = await file.arrayBuffer();
        mammoth.extractRawText({ arrayBuffer: arrayBuffer })
            .then(async (result) => {
                const lines = result.value.split(/\r?\n/).filter(line => line.trim() !== "");
                alert(`Found ${lines.length} lines. Analyzing slowly...`);
                for (const line of lines) {
                    await sendToAI(line);
                    await delay(6000); // WAIT 6 SECONDS
                }
                alert("Done!");
            })
            .catch(err => alert("Error parsing Word doc."));
    } else if (['mp3','wav','pdf'].includes(ext)) {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = async () => {
            const base64 = reader.result.split(',')[1];
            await sendToAI(null, 0, base64, file.type);
            alert("File Sent");
        }
    } else { alert("Use .txt for batch text or .mp3 for audio"); }
}

function resetStopwatchUI() { isMeasuring=false; clearInterval(stopwatchInterval); document.getElementById('stopwatchDisplay').innerText="00.00"; document.getElementById('btnMeasure').innerText="⏱️ Start"; document.getElementById('btnMeasure').disabled=false; renderRows(); }

async function handleStopwatchAction() {
    const btn = document.getElementById('btnMeasure');
    if (!isMeasuring) {
        isMeasuring = true; currentRowIndex = 0; stepStartTime = Date.now();
        stopwatchInterval = setInterval(() => { document.getElementById('stopwatchDisplay').innerText = ((Date.now()-stepStartTime)/1000).toFixed(2); }, 50);
        btn.innerText = "⏱️ Lap (Next)"; renderRows(0);
    } else {
        const dur = ((Date.now()-stepStartTime)/1000).toFixed(2);
        await fetch(`${API_BASE}/updateRowTime`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ rowID: sessionRows[currentRowIndex].ID, actualTime: Number(dur) }) });
        sessionRows[currentRowIndex].actualTime = Number(dur);
        currentRowIndex++;
        if (currentRowIndex < sessionRows.length) { stepStartTime = Date.now(); renderRows(currentRowIndex); }
        else { clearInterval(stopwatchInterval); isMeasuring=false; document.getElementById('stopwatchDisplay').innerText="Done"; btn.innerText="✅ Complete"; btn.disabled=true; renderRows(); }
    }
}

async function syncToSAP() {
    if(!confirm("Sync?")) return;
    const res = await fetch(`${API_BASE}/syncToSAP`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ sessionID: currentSessionId }) });
    const d = await res.json();
    alert(d.value);
}

function exportToExcel() {
    if(!sessionRows.length) return alert("No data.");
    const data = sessionRows.map((r,i) => ({ Seq: i+1, Desc: r.description, Std: r.standardTime, Act: r.actualTime, Var: (r.actualTime-r.standardTime).toFixed(2) }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, "Analysis");
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: "application/octet-stream" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a"); document.body.appendChild(a); a.href = url; a.download = "MOST_Report.xlsx"; a.click();
}