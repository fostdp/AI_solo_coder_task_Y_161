const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'microfluidics.db');
const db = new sqlite3.Database(dbPath);

function initDatabase() {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run(`
        CREATE TABLE IF NOT EXISTS fluid_params (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          continuous_flow REAL NOT NULL,
          dispersed_flow REAL NOT NULL,
          continuous_viscosity REAL DEFAULT 1.0,
          dispersed_viscosity REAL DEFAULT 1.0,
          interfacial_tension REAL DEFAULT 0.05,
          channel_width REAL DEFAULT 100,
          contact_angle REAL DEFAULT 90,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      db.run(`
        CREATE TABLE IF NOT EXISTS droplet_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          param_id INTEGER,
          droplet_size REAL NOT NULL,
          mixing_efficiency REAL NOT NULL,
          generation_rate REAL NOT NULL,
          generation_mode TEXT,
          capillary_number REAL,
          reynolds_number REAL,
          weber_number REAL,
          wettability_number REAL,
          contact_angle REAL,
          wetting_state TEXT,
          velocity_field TEXT,
          interface_data TEXT,
          field_storage TEXT,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (param_id) REFERENCES fluid_params(id)
        )
      `);

      db.run(`
        CREATE TABLE IF NOT EXISTS field_snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          snapshot_id INTEGER,
          field_name TEXT NOT NULL,
          field_type TEXT NOT NULL,
          field_data TEXT,
          units TEXT,
          description TEXT,
          timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (snapshot_id) REFERENCES droplet_snapshots(id)
        )
      `, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });
}

function saveFluidParams(params) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`
      INSERT INTO fluid_params 
      (continuous_flow, dispersed_flow, continuous_viscosity, dispersed_viscosity, interfacial_tension, channel_width, contact_angle)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      params.continuous_flow,
      params.dispersed_flow,
      params.continuous_viscosity || 1.0,
      params.dispersed_viscosity || 1.0,
      params.interfacial_tension || 0.05,
      params.channel_width || 100,
      params.contact_angle || 90,
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
    stmt.finalize();
  });
}

function saveDropletSnapshot(snapshot) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`
      INSERT INTO droplet_snapshots 
      (param_id, droplet_size, mixing_efficiency, generation_rate, generation_mode, 
       capillary_number, reynolds_number, weber_number, wettability_number, 
       contact_angle, wetting_state, velocity_field, interface_data, field_storage)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    stmt.run(
      snapshot.param_id || null,
      snapshot.droplet_size,
      snapshot.mixing_efficiency,
      snapshot.generation_rate,
      snapshot.generation_mode || null,
      snapshot.capillary_number || null,
      snapshot.reynolds_number || null,
      snapshot.weber_number || null,
      snapshot.wettability_number || null,
      snapshot.contact_angle || null,
      snapshot.wetting_state || null,
      snapshot.velocity_field ? JSON.stringify(snapshot.velocity_field) : null,
      snapshot.interface_data ? JSON.stringify(snapshot.interface_data) : null,
      snapshot.field_storage ? JSON.stringify(snapshot.field_storage) : null,
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
    stmt.finalize();
  });
}

function saveFieldSnapshots(snapshotId, fields) {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(`
      INSERT INTO field_snapshots 
      (snapshot_id, field_name, field_type, field_data, units, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    
    let completed = 0;
    const total = fields.length;
    let hasError = false;
    
    fields.forEach(field => {
      stmt.run(
        snapshotId,
        field.name,
        field.type,
        JSON.stringify(field.data),
        field.metadata?.units || '',
        field.metadata?.description || '',
        function(err) {
          if (err && !hasError) {
            hasError = true;
            reject(err);
            return;
          }
          completed++;
          if (completed === total && !hasError) {
            resolve();
          }
        }
      );
    });
    
    stmt.finalize();
  });
}

function getFluidParams(limit = 20) {
  return new Promise((resolve, reject) => {
    db.all(
      'SELECT * FROM fluid_params ORDER BY created_at DESC LIMIT ?',
      [limit],
      (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      }
    );
  });
}

function getDropletSnapshots(limit = 50) {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT ds.*, fp.continuous_flow, fp.dispersed_flow 
      FROM droplet_snapshots ds
      LEFT JOIN fluid_params fp ON ds.param_id = fp.id
      ORDER BY ds.timestamp DESC LIMIT ?
    `, [limit], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function getSizeDistributionStatistics(minSize = 0, maxSize = 1000, bins = 20) {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT 
        COUNT(*) as total_count,
        AVG(droplet_size) as mean_size,
        MIN(droplet_size) as min_size,
        MAX(droplet_size) as max_size,
        AVG(mixing_efficiency) as avg_mixing_efficiency,
        AVG(generation_rate) as avg_generation_rate
      FROM droplet_snapshots
      WHERE droplet_size BETWEEN ? AND ?
    `, [minSize, maxSize], (err, stats) => {
      if (err) reject(err);
      else {
        const binWidth = (maxSize - minSize) / bins;
        const histogram = [];
        
        let completed = 0;
        let hasError = false;
        
        for (let i = 0; i < bins; i++) {
          const binMin = minSize + i * binWidth;
          const binMax = minSize + (i + 1) * binWidth;
          
          db.get(`
            SELECT COUNT(*) as count 
            FROM droplet_snapshots 
            WHERE droplet_size >= ? AND droplet_size < ?
          `, [binMin, binMax], (err, row) => {
            if (err && !hasError) {
              hasError = true;
              reject(err);
              return;
            }
            
            histogram.push({
              bin_min: binMin,
              bin_max: binMax,
              bin_center: (binMin + binMax) / 2,
              count: row.count
            });
            
            completed++;
            if (completed === bins && !hasError) {
              histogram.sort((a, b) => a.bin_min - b.bin_min);
              resolve({
                summary: stats[0],
                histogram,
                bin_width: binWidth,
                num_bins: bins
              });
            }
          });
        }
      }
    });
  });
}

function getModeDistribution() {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT 
        generation_mode,
        COUNT(*) as count,
        AVG(droplet_size) as avg_size,
        AVG(mixing_efficiency) as avg_efficiency,
        AVG(capillary_number) as avg_ca
      FROM droplet_snapshots
      GROUP BY generation_mode
      ORDER BY count DESC
    `, [], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function getTimeSeriesData(hours = 24) {
  return new Promise((resolve, reject) => {
    db.all(`
      SELECT 
        timestamp,
        droplet_size,
        mixing_efficiency,
        generation_rate,
        generation_mode,
        capillary_number
      FROM droplet_snapshots
      WHERE timestamp >= datetime('now', ?)
      ORDER BY timestamp ASC
    `, [`-${hours} hours`], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

module.exports = {
  initDatabase,
  saveFluidParams,
  saveDropletSnapshot,
  saveFieldSnapshots,
  getFluidParams,
  getDropletSnapshots,
  getSizeDistributionStatistics,
  getModeDistribution,
  getTimeSeriesData
};
