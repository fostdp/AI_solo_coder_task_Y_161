class WorkerPool {
  constructor(workerScript, poolSize = 2) {
    this.workers = [];
    this.taskQueue = [];
    this.activeTasks = new Map();
    this.taskIdCounter = 0;

    for (let i = 0; i < poolSize; i++) {
      const worker = new Worker(workerScript);
      worker.onmessage = (e) => this.handleMessage(e);
      worker.onerror = (e) => this.handleError(e);
      this.workers.push({ worker, busy: false });
    }
  }

  handleMessage(e) {
    const { id, success, result, error } = e.data;
    const task = this.activeTasks.get(id);
    if (task) {
      this.activeTasks.delete(id);
      task.worker.busy = false;

      if (success) {
        task.resolve(result);
      } else {
        task.reject(new Error(error));
      }

      this.processQueue();
    }
  }

  handleError(e) {
    console.error('Worker error:', e);
  }

  submit(task, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.taskIdCounter;
      this.taskQueue.push({ id, task, params, resolve, reject });
      this.processQueue();
    });
  }

  processQueue() {
    const idleWorker = this.workers.find(w => !w.busy);
    if (!idleWorker || this.taskQueue.length === 0) return;

    const task = this.taskQueue.shift();
    idleWorker.busy = true;
    this.activeTasks.set(task.id, { ...task, worker: idleWorker });
    idleWorker.worker.postMessage({ id: task.id, task: task.task, params: task.params });
  }

  terminate() {
    this.workers.forEach(w => w.worker.terminate());
    this.workers = [];
  }
}

const workerPool = new WorkerPool('flowSolver.worker.js', 2);

class CanvasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    
    this.layers = {
      background: this.createLayer(),
      channel: this.createLayer(),
      flow: this.createLayer(),
      droplets: this.createLayer(),
      streamlines: this.createLayer(),
      ui: this.createLayer()
    };

    this.config = {
      channelY: 200,
      channelHeight: 80,
      junctionX: 200,
      channelStartX: 50,
      channelEndX: 850,
      dispersedChannelY: 160,
      dispersedChannelHeight: 40
    };

    this.animationFrame = 0;
    this.isAnimating = true;
    this.droplets = [];
    this.lastDropletTime = 0;
    this.streamlines = [];
  }

  createLayer() {
    const canvas = document.createElement('canvas');
    canvas.width = this.canvas.width;
    canvas.height = this.canvas.height;
    return {
      canvas,
      ctx: canvas.getContext('2d')
    };
  }

  clearLayer(layer) {
    layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
  }

  clearAll() {
    Object.values(this.layers).forEach(layer => this.clearLayer(layer));
  }

  composite() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    
    const order = ['background', 'channel', 'flow', 'droplets', 'streamlines', 'ui'];
    order.forEach(layerName => {
      this.ctx.drawImage(this.layers[layerName].canvas, 0, 0);
    });
  }

  drawBackground() {
    const { ctx } = this.layers.background;
    this.clearLayer(this.layers.background);
    
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  drawChannel() {
    const { ctx } = this.layers.channel;
    this.clearLayer(this.layers.channel);
    
    ctx.strokeStyle = '#444';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(this.config.channelStartX, this.config.channelY);
    ctx.lineTo(this.config.channelEndX, this.config.channelY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(this.config.junctionX - 100, this.config.dispersedChannelY - 60);
    ctx.lineTo(this.config.junctionX, this.config.channelY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(50, 50, 80, 0.6)';
    ctx.fillRect(
      this.config.channelStartX, 
      this.config.channelY - this.config.channelHeight / 2, 
      this.config.channelEndX - this.config.channelStartX, 
      this.config.channelHeight
    );

    ctx.save();
    ctx.translate(this.config.junctionX - 50, this.config.dispersedChannelY - 20);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(0, -this.config.dispersedChannelHeight / 2, 80, this.config.dispersedChannelHeight);
    ctx.restore();
  }

  drawFlowParticles(params) {
    const { ctx } = this.layers.flow;
    this.clearLayer(this.layers.flow);
    
    const continuousOffset = (this.animationFrame * params.continuous_flow * 0.3) % 30;
    for (let i = 0; i < 8; i++) {
      const x = this.config.channelStartX + 20 + i * 40 + continuousOffset;
      if (x < this.config.channelEndX - 20) {
        this.drawParticle(ctx, x, this.config.channelY, 3, 'rgba(255, 215, 0, 0.4)');
      }
    }

    const dispersedOffset = (this.animationFrame * params.dispersed_flow * 0.3) % 25;
    for (let i = 0; i < 4; i++) {
      const progress = (i * 25 + dispersedOffset) / 100;
      if (progress < 1) {
        const x = (this.config.junctionX - 50) - 40 + progress * 60;
        const y = (this.config.dispersedChannelY - 20) - progress * 40;
        this.drawParticle(ctx, x, y, 4, 'rgba(100, 200, 255, 0.6)');
      }
    }
  }

  drawParticle(ctx, x, y, size, color) {
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  drawDroplets(droplets) {
    const { ctx } = this.layers.droplets;
    this.clearLayer(this.layers.droplets);

    droplets.forEach(droplet => {
      this.drawDroplet(ctx, droplet);
    });
  }

  drawDroplet(ctx, droplet) {
    const { x, y, radius, mixingEfficiency, phase } = droplet;

    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, 'rgba(100, 200, 255, 0.9)');
    gradient.addColorStop(0.7, 'rgba(50, 150, 255, 0.7)');
    gradient.addColorStop(1, 'rgba(30, 100, 200, 0.5)');

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.strokeStyle = 'rgba(100, 200, 255, 0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();

    this.drawMixingProgress(ctx, droplet);
  }

  drawMixingProgress(ctx, droplet) {
    const barWidth = droplet.radius * 1.5;
    const barHeight = 4;
    const barX = droplet.x - barWidth / 2;
    const barY = droplet.y + droplet.radius + 10;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(barX, barY, barWidth, barHeight);

    const mixColor = droplet.mixingEfficiency > 0.7 ? '#00ff88' : 
                     droplet.mixingEfficiency > 0.4 ? '#ffdd00' : '#ff6644';
    ctx.fillStyle = mixColor;
    ctx.fillRect(barX, barY, barWidth * droplet.mixingEfficiency, barHeight);
  }

  drawStreamlines(velocityField, centerX, centerY, scale = 1) {
    const { ctx } = this.layers.streamlines;
    this.clearLayer(this.layers.streamlines);

    if (!velocityField || !velocityField.velocity_vectors) return;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;

    velocityField.velocity_vectors.forEach(v => {
      const startX = centerX + v.x * scale * 500;
      const startY = centerY + v.y * scale * 500;
      const endX = startX + v.vx * scale * 5000;
      const endY = startY + v.vy * scale * 5000;

      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();

      const angle = Math.atan2(v.vy, v.vx);
      const arrowSize = 4;
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(
        endX - arrowSize * Math.cos(angle - Math.PI / 6),
        endY - arrowSize * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(endX, endY);
      ctx.lineTo(
        endX - arrowSize * Math.cos(angle + Math.PI / 6),
        endY - arrowSize * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    });
  }

  drawInternalCirculation(droplet) {
    const { ctx } = this.layers.streamlines;

    const circulationLines = 3;
    for (let i = 0; i < circulationLines; i++) {
      const r = droplet.radius * (0.3 + i * 0.25);
      ctx.beginPath();
      ctx.arc(droplet.x, droplet.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.15 - i * 0.04})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      ctx.lineDashOffset = -droplet.phase * 20 * (i % 2 === 0 ? 1 : -1);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    droplet.particles.forEach(p => {
      const px = droplet.x + Math.cos(p.angle) * p.distance;
      const py = droplet.y + Math.sin(p.angle) * p.distance;

      ctx.beginPath();
      ctx.arc(px, py, 2, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    });
  }

  drawLabels() {
    const { ctx } = this.layers.ui;
    this.clearLayer(this.layers.ui);

    ctx.font = '12px Arial';
    ctx.fillStyle = '#aaa';

    ctx.fillText('连续相入口', this.config.channelStartX, this.config.channelY - 50);
    ctx.fillText('分散相入口', this.config.junctionX - 100, this.config.dispersedChannelY - 80);
    ctx.fillText('出口', this.config.channelEndX - 30, this.config.channelY - 50);

    ctx.font = '14px Arial';
    ctx.fillStyle = '#00d9ff';
    ctx.fillText('T型微通道', this.config.channelStartX + 350, 50);
  }

  render() {
    this.composite();
  }
}

class Droplet {
  constructor(x, y, radius, mixingEfficiency, velocity) {
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.mixingEfficiency = mixingEfficiency;
    this.velocity = velocity;
    this.phase = Math.random() * Math.PI * 2;
    this.particles = this.generateParticles();
    this.age = 0;
  }

  generateParticles() {
    const particles = [];
    const count = 12;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dist = this.radius * 0.6;
      particles.push({
        angle,
        distance: dist,
        color: i < count / 2 ? '#ff6b6b' : '#4ecdc4'
      });
    }
    return particles;
  }

  update(deltaTime) {
    this.x += this.velocity * deltaTime * 2;
    this.phase += deltaTime * 3;
    this.age += deltaTime;

    const circulationStrength = this.mixingEfficiency * 2;
    this.particles.forEach(p => {
      p.angle += deltaTime * circulationStrength * 2;
      p.distance = this.radius * (0.4 + 0.3 * Math.sin(this.phase + p.angle * 0.5));
    });
  }
}

class MicrofluidicsApp {
  constructor() {
    this.canvas = document.getElementById('simulationCanvas');
    this.renderer = new CanvasRenderer(this.canvas);
    
    this.params = {
      continuous_flow: 10,
      dispersed_flow: 2,
      continuous_viscosity: 1.0,
      dispersed_viscosity: 1.0,
      interfacial_tension: 0.05,
      channel_width: 100,
      contact_angle: 90
    };

    this.currentResults = null;
    this.currentParamId = null;
    this.droplets = [];
    
    this.init();
  }

  async init() {
    this.setupControls();
    this.renderer.drawBackground();
    this.renderer.drawChannel();
    this.renderer.drawLabels();
    this.renderer.render();
    
    await this.calculateResults();
    this.loadParamHistory();
    this.loadSnapshotHistory();
    this.animate();
  }

  setupControls() {
    const controls = [
      { id: 'continuousFlow', param: 'continuous_flow', display: 'continuousFlowValue' },
      { id: 'dispersedFlow', param: 'dispersed_flow', display: 'dispersedFlowValue' },
      { id: 'continuousViscosity', param: 'continuous_viscosity', display: 'continuousViscosityValue' },
      { id: 'dispersedViscosity', param: 'dispersed_viscosity', display: 'dispersedViscosityValue' },
      { id: 'interfacialTension', param: 'interfacial_tension', display: 'interfacialTensionValue' },
      { id: 'contactAngle', param: 'contact_angle', display: 'contactAngleValue' }
    ];

    controls.forEach(ctrl => {
      const input = document.getElementById(ctrl.id);
      const display = document.getElementById(ctrl.display);
      
      if (input) {
        input.addEventListener('input', () => {
          this.params[ctrl.param] = parseFloat(input.value);
          if (display) display.textContent = input.value;
          this.calculateResults();
        });
      }
    });

    document.getElementById('saveParams')?.addEventListener('click', async () => {
      try {
        const response = await fetch('/api/params', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.params)
        });
        const result = await response.json();
        this.currentParamId = result.id;
        this.loadParamHistory();
        this.showNotification('参数已保存！');
      } catch (error) {
        console.error('保存参数错误:', error);
      }
    });

    document.getElementById('saveSnapshot')?.addEventListener('click', async () => {
      if (!this.currentResults) {
        alert('请先等待计算结果！');
        return;
      }
      
      try {
        await fetch('/api/snapshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            param_id: this.currentParamId,
            droplet_size: this.currentResults.droplet_size,
            mixing_efficiency: this.currentResults.mixing_efficiency,
            generation_rate: this.currentResults.generation_rate,
            generation_mode: this.currentResults.generation_mode,
            capillary_number: this.currentResults.capillary_number,
            reynolds_number: this.currentResults.reynolds_number,
            weber_number: this.currentResults.weber_number,
            wettability_number: this.currentResults.wettability_number,
            contact_angle: this.currentResults.contact_angle,
            wetting_state: this.currentResults.wetting_state,
            velocity_field: this.currentResults.velocity_field,
            interface_data: this.currentResults.interface_data,
            field_storage: this.currentResults.field_storage
          })
        });
        this.loadSnapshotHistory();
        this.loadStatistics();
        this.showNotification('快照已保存（含完整多物理场数据）！');
      } catch (error) {
        console.error('保存快照错误:', error);
      }
    });

    document.getElementById('toggleAnimation')?.addEventListener('click', function() {
      this.renderer.isAnimating = !this.renderer.isAnimating;
      this.textContent = this.renderer.isAnimating ? '暂停' : '继续';
      this.className = this.renderer.isAnimating ? 'btn btn-success' : 'btn btn-secondary';
    }.bind(this));
  }

  async calculateResults() {
    try {
      this.showCalculatingIndicator(true);
      
      const result = await workerPool.submit('calculate', this.params);
      this.currentResults = result;
      
      this.updateResultDisplay();
      this.showCalculatingIndicator(false);
    } catch (error) {
      console.error('计算错误:', error);
      this.showCalculatingIndicator(false);
      
      try {
        const response = await fetch('/api/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.params)
        });
        this.currentResults = await response.json();
        this.updateResultDisplay();
      } catch (fallbackError) {
        console.error('Fallback计算错误:', fallbackError);
      }
    }
  }

  showCalculatingIndicator(show) {
    const indicator = document.getElementById('calculatingIndicator');
    if (indicator) {
      indicator.style.display = show ? 'block' : 'none';
    }
  }

  updateResultDisplay() {
    if (!this.currentResults) return;
    
    const r = this.currentResults;
    
    document.getElementById('dropletSize').textContent = r.droplet_size.toFixed(1);
    document.getElementById('mixingEfficiency').textContent = (r.mixing_efficiency * 100).toFixed(1);
    document.getElementById('generationRate').textContent = r.generation_rate.toFixed(2);
    document.getElementById('capillaryNumber').textContent = r.capillary_number.toExponential(2);
    document.getElementById('reynoldsNumber').textContent = r.reynolds_number.toExponential(2);
    document.getElementById('weberNumber').textContent = r.weber_number.toExponential(2);
    document.getElementById('wettabilityNumber').textContent = r.wettability_number.toExponential(2);
    
    if (r.generation_mode) {
      const modeNames = {
        'squeezing': '挤压模式',
        'dripping': '滴流模式',
        'jetting': '射流模式',
        'transition_squeeze_drip': '挤压-滴流过渡',
        'transition_drip_jet': '滴流-射流过渡'
      };
      document.getElementById('generationMode').textContent = modeNames[r.generation_mode] || r.generation_mode;
    }

    if (r.wetting_state) {
      const stateNames = {
        'superhydrophilic': '超亲水',
        'hydrophilic': '亲水',
        'hydrophobic': '疏水',
        'superhydrophobic': '超疏水'
      };
      document.getElementById('wettingState').textContent = stateNames[r.wetting_state] || r.wetting_state;
    }
    
    if (r.velocity_field) {
      document.getElementById('recirculationStrength').textContent = r.velocity_field.recirculation_strength.toExponential(2);
      document.getElementById('reynoldsNumber').textContent = r.velocity_field.reynolds_number.toFixed(3);
    }
  }

  generateDroplet() {
    if (!this.currentResults) return;

    const now = Date.now();
    const interval = 1000 / (this.currentResults.generation_rate || 1);
    
    if (now - this.renderer.lastDropletTime > interval) {
      const scale = 0.8;
      const radius = (this.currentResults.droplet_size / 100) * 25 * scale;
      const velocity = (this.params.continuous_flow + this.params.dispersed_flow) * 0.5;
      
      const droplet = new Droplet(
        this.renderer.config.junctionX + radius,
        this.renderer.config.channelY,
        radius,
        this.currentResults.mixing_efficiency,
        velocity
      );
      this.droplets.push(droplet);
      this.renderer.lastDropletTime = now;
    }
  }

  animate() {
    if (!this.renderer.isAnimating) {
      requestAnimationFrame(() => this.animate());
      return;
    }

    this.renderer.animationFrame++;
    
    this.renderer.drawFlowParticles(this.params);
    
    this.generateDroplet();
    
    this.droplets = this.droplets.filter(d => d.x < this.renderer.config.channelEndX + 50);
    this.droplets.forEach(d => d.update(0.016));
    
    this.renderer.clearLayer(this.renderer.layers.droplets);
    this.renderer.drawDroplets(this.droplets);
    
    this.renderer.clearLayer(this.renderer.layers.streamlines);
    this.droplets.forEach(d => {
      this.renderer.drawInternalCirculation(d);
      
      if (this.currentResults?.velocity_field) {
        this.renderer.drawStreamlines(
          this.currentResults.velocity_field,
          d.x, d.y, 0.5
        );
      }
    });

    this.renderer.render();
    
    requestAnimationFrame(() => this.animate());
  }

  async loadParamHistory() {
    try {
      const response = await fetch('/api/params?limit=10');
      const data = await response.json();
      const tbody = document.querySelector('#paramsTable tbody');
      if (!tbody) return;
      
      tbody.innerHTML = '';
      data.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${new Date(row.created_at).toLocaleTimeString()}</td>
          <td>${row.continuous_flow}</td>
          <td>${row.dispersed_flow}</td>
          <td>${row.contact_angle || 90}°</td>
          <td>${row.channel_width.toFixed(1)}</td>
        `;
        tbody.appendChild(tr);
      });
    } catch (error) {
      console.error('加载历史参数错误:', error);
    }
  }

  async loadSnapshotHistory() {
    try {
      const response = await fetch('/api/snapshots?limit=10');
      const data = await response.json();
      const tbody = document.querySelector('#snapshotsTable tbody');
      if (!tbody) return;
      
      tbody.innerHTML = '';
      data.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${new Date(row.timestamp).toLocaleTimeString()}</td>
          <td>${row.droplet_size.toFixed(1)}</td>
          <td>${(row.mixing_efficiency * 100).toFixed(1)}%</td>
          <td>${row.generation_rate.toFixed(2)}</td>
          <td>${row.generation_mode || '-'}</td>
        `;
        tbody.appendChild(tr);
      });
    } catch (error) {
      console.error('加载快照历史错误:', error);
    }
  }

  async loadStatistics() {
    try {
      const [sizeDist, modeDist, timeSeries] = await Promise.all([
        fetch('/api/statistics/size-distribution?bins=10').then(r => r.json()),
        fetch('/api/statistics/mode-distribution').then(r => r.json()),
        fetch('/api/statistics/time-series?hours=1').then(r => r.json())
      ]);

      this.updateSizeDistributionChart(sizeDist);
      this.updateModeDistributionChart(modeDist);
      this.updateTimeSeriesChart(timeSeries);
    } catch (error) {
      console.error('加载统计数据错误:', error);
    }
  }

  updateSizeDistributionChart(stats) {
    const container = document.getElementById('sizeDistribution');
    if (!container || !stats.histogram) return;

    const maxCount = Math.max(...stats.histogram.map(b => b.count), 1);
    container.innerHTML = stats.summary ? `
      <div class="stats-summary">
        <div class="stat-item"><span>总数:</span> ${stats.summary.total_count || 0}</div>
        <div class="stat-item"><span>平均尺寸:</span> ${stats.summary.mean_size?.toFixed(1) || '-'} μm</div>
        <div class="stat-item"><span>尺寸范围:</span> ${stats.summary.min_size?.toFixed(1) || '-'} - ${stats.summary.max_size?.toFixed(1) || '-'} μm</div>
      </div>
    ` : '';

    container.innerHTML += `<div class="histogram">
      ${stats.histogram.map(bin => `
        <div class="histogram-bar" style="height: ${(bin.count / maxCount) * 100}%" title="${bin.bin_center.toFixed(0)}μm: ${bin.count}">
          <span class="count">${bin.count}</span>
        </div>
      `).join('')}
    </div>
    <div class="histogram-labels">
      ${stats.histogram.filter((_, i) => i % 2 === 0).map(bin => `
        <span>${bin.bin_center.toFixed(0)}</span>
      `).join('')}
    </div>`;
  }

  updateModeDistributionChart(distribution) {
    const container = document.getElementById('modeDistribution');
    if (!container) return;

    const modeNames = {
      'squeezing': '挤压',
      'dripping': '滴流',
      'jetting': '射流'
    };

    container.innerHTML = distribution.map(mode => `
      <div class="mode-bar">
        <div class="mode-label">${modeNames[mode.generation_mode] || mode.generation_mode}</div>
        <div class="mode-bar-fill" style="width: ${mode.count * 20}%"></div>
        <div class="mode-count">${mode.count}</div>
      </div>
    `).join('');
  }

  updateTimeSeriesChart(data) {
    const container = document.getElementById('timeSeries');
    if (!container) return;

    if (data.length === 0) {
      container.innerHTML = '<div class="no-data">暂无数据</div>';
      return;
    }

    const maxSize = Math.max(...data.map(d => d.droplet_size));
    const minSize = Math.min(...data.map(d => d.droplet_size));
    const range = maxSize - minSize || 1;

    container.innerHTML = `
      <svg viewBox="0 0 400 100" class="time-series-chart">
        ${data.map((d, i) => {
          const x = (i / (data.length - 1)) * 380 + 10;
          const y = 90 - ((d.droplet_size - minSize) / range) * 70;
          return `<circle cx="${x}" cy="${y}" r="3" fill="#00d9ff">
            <title>${new Date(d.timestamp).toLocaleTimeString()}: ${d.droplet_size.toFixed(1)}μm</title>
          </circle>`;
        }).join('')}
        ${data.map((d, i) => {
          if (i === 0) return '';
          const prev = data[i - 1];
          const x1 = ((i - 1) / (data.length - 1)) * 380 + 10;
          const y1 = 90 - ((prev.droplet_size - minSize) / range) * 70;
          const x2 = (i / (data.length - 1)) * 380 + 10;
          const y2 = 90 - ((d.droplet_size - minSize) / range) * 70;
          return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#00d9ff" stroke-width="1"/>`;
        }).join('')}
      </svg>
    `;
  }

  showNotification(message) {
    const notification = document.createElement('div');
    notification.className = 'notification';
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: rgba(0, 217, 255, 0.9);
      color: #000;
      padding: 10px 20px;
      border-radius: 5px;
      z-index: 1000;
      animation: slideIn 0.3s ease;
    `;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 3000);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new MicrofluidicsApp();
});
