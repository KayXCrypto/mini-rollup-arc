// ==================== explorer/server.js (use storage JSON) ====================
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs/promises');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static(path.join(__dirname, 'public'))); 

const DATA_FILE = path.join(__dirname, '..', 'indexer', 'rollup_data.json');

async function loadRollupData() {
    try {
        const data = await fs.readFile(DATA_FILE, 'utf-8');
        return JSON.parse(data);
    } catch (error) {
        if (error.code === 'ENOENT') {
            return { batches: [] }; 
        }
        console.error('Lỗi khi tải dữ liệu cho API:', error.message);
        throw new Error('Internal Server Error: Could not load rollup data.');
    }
}

// --- API Routes ---


app.get('/api/batches', async (req, res) => {
    try {
        const data = await loadRollupData();
        res.json(data.batches);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/batch/:id', async (req, res) => {
    try {
        const batchId = parseInt(req.params.id);
        const data = await loadRollupData();
        
        const batch = data.batches.find(b => b.batchId === batchId);

        if (!batch) {
            return res.status(404).json({ error: 'Batch not found' });
        }
        
        res.json({ batch, transactions: batch.transactions });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`\n🚀 Explorer API đang chạy trên http://localhost:${PORT}`);
    console.log(`Truy cập http://localhost:${PORT} để xem giao diện.`);
});