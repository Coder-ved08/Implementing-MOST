# Mahindra & Mahindra: AI-Powered MOST Analyzer

A Proof of Concept (POC) Industrial Engineering tool developed to automate **BasicMOST** (Maynard Operation Sequence Technique) calculations using Generative AI.

This application allows operators to capture shop floor operations via **Voice or Text**, analyzes them using **Google Gemini AI**, and simulates integration with **SAP S/4HANA Manufacturing**.

## 🚀 Key Features

* **AI-Driven Analysis:** Uses Google Gemini (1.5 Flash) to convert natural language descriptions into MOST codes (e.g., `A1 B0 G1 A1 B0 P1 A0`).
* **Circuit Breaker Logic:** Automatic fallback to local Rule-Based calculation if the AI service is offline or rate-limited.
* **Session Management:** Create, name, switch between, and delete analysis sessions.
* **Voice-to-Text:** Built-in speech recognition for hands-free operation capture.
* **S/4HANA Simulation:** Simulates an OData integration with SAP S/4HANA Cloud, including a replica `AFRU` (Order Confirmation) table.
* **Excel Export:** Download analysis results as `.xlsx` files.
* **Persistent Database:** Uses SQLite to save sessions, users, and history locally.

## 🛠️ Tech Stack

* **Framework:** SAP Cloud Application Programming Model (CAP) - Node.js
* **Database:** SQLite (File-based persistence)
* **AI Engine:** Google Gemini API (`gemini-1.5-flash`)
* **Frontend:** HTML5, CSS3 (Mahindra Red Theme), Vanilla JavaScript
* **Integration:** Mock OData V2/V4 Services

## ⚙️ Setup & Installation

1.  **Clone the Repository**
    ```bash
    git clone [https://github.com/Coder-ved08/Implementing-MOST.git](https://github.com/Coder-ved08/Implementing-MOST.git)
    cd Implementing-MOST
    ```

2.  **Install Dependencies**
    ```bash
    npm install
    ```

3.  **Configure Environment**
    Create a `.env` file in the root directory and add your Google Gemini API Key:
    ```env
    GEMINI_API_KEY=your_actual_api_key_here
    ```

4.  **Initialize Database**
    Deploy the schema and load seed data (Users/Plants):
    ```bash
    CDS_SQLITE_IMPL=sqlite3 npx cds deploy --to sqlite:sqlite.db
    ```

5.  **Start the Server**
    ```bash
    npm start
    ```

## 🔐 Login Credentials (Demo)

The system is pre-loaded with users for specific M&M plants:

| Username | Password | Plant Location |
| :--- | :--- | :--- |
| `vedant` | `admin123` | Chakan Plant (Pune) |
| `operator1` | `pass123` | Chakan Plant (Pune) |
| `mumbai_op` | `pass123` | Kandivali Plant (Mumbai) |

## 📖 How to Use

1.  **Login:** Use one of the credentials above.
2.  **Create Session:** Click **+ New Session** and give it a name (e.g., "Door Assembly").
3.  **Input:** Click **🎤 Voice** to record or **📂 File** to upload a text description.
4.  **Analyze:** Click **⚡ Analyze Operation**. The system will calculate TMU and Standard Time.
5.  **Sync:** Click **☁️ Sync to HANA**. This opens the simulator to push data to the ERP replica table.
6.  **Verify:** Scroll down to view the **S/4HANA Replica Table** to confirm data storage.

## ⚠️ Disclaimer
This is a Proof of Concept (POC) designed for demonstration purposes. It uses a simulation for SAP S/4HANA connectivity and does not connect to a live ERP production environment.