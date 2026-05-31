const express = require('express');
const cors = require('cors');
const path = require('path');
const { MultiPhysicsSolver } = require('./multiPhysicsModel');
const { 
  initDatabase,
  saveFluidParams, 
  saveDropletSnapshot,
  saveFieldSnapshots,
  getFluidParams, 
  getDropletSnapshots,
  getSizeDistributionStatistics,
  getModeDistribution,
  getTimeSeriesData
} = require('./database');

const solver = new MultiPhysicsSolver();

const app = express();
const PORT = 8080;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/calculate', (req, res) => {
  try {
    const params = req.body;
    
    if (!params.continuous_flow || !params.dispersed_flow) {
      return res.status(400).json({ 
        error: '连续相流量和分散相流量是必需参数' 
      });
    }
    
    const results = solver.solve(params);
    res.json(results);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/params', async (req, res) => {
  try {
    const params = req.body;
    const id = await saveFluidParams(params);
    res.json({ id, success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/params', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;
    const params = await getFluidParams(limit);
    res.json(params);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/snapshot', async (req, res) => {
  try {
    const snapshot = req.body;
    const id = await saveDropletSnapshot(snapshot);
    
    if (snapshot.field_storage?.fields) {
      await saveFieldSnapshots(id, snapshot.field_storage.fields);
    }
    
    res.json({ id, success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snapshots', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const snapshots = await getDropletSnapshots(limit);
    res.json(snapshots);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/statistics/size-distribution', async (req, res) => {
  try {
    const minSize = parseFloat(req.query.min) || 0;
    const maxSize = parseFloat(req.query.max) || 1000;
    const bins = parseInt(req.query.bins) || 20;
    const stats = await getSizeDistributionStatistics(minSize, maxSize, bins);
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/statistics/mode-distribution', async (req, res) => {
  try {
    const distribution = await getModeDistribution();
    res.json(distribution);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/statistics/time-series', async (req, res) => {
  try {
    const hours = parseInt(req.query.hours) || 24;
    const data = await getTimeSeriesData(hours);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function startServer() {
  try {
    await initDatabase();
    app.listen(PORT, () => {
      console.log(`微流体模拟器服务运行在 http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('数据库初始化失败:', error);
  }
}

startServer();
