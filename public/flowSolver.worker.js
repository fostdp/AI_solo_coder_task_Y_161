const FieldDataType = Object.freeze({
  SCALAR: 'scalar',
  VECTOR: 'vector',
  TENSOR: 'tensor'
});

class FieldData {
  constructor(name, type, data, metadata = {}) {
    this.name = name;
    this.type = type;
    this.data = data;
    this.metadata = {
      timestamp: Date.now(),
      units: metadata.units || '',
      description: metadata.description || '',
      ...metadata
    };
  }
}

class FieldStorage {
  constructor() {
    this.fields = new Map();
    this.history = [];
  }

  addField(field) {
    this.fields.set(field.name, field);
    return this;
  }

  getAllFields() {
    return Array.from(this.fields.values());
  }

  toJSON() {
    return {
      fields: this.getAllFields().map(f => ({
        name: f.name,
        type: f.type,
        data: f.data,
        metadata: f.metadata
      })),
      history: this.history
    };
  }
}

class WettabilityModel {
  constructor(params = {}) {
    this.contactAngle = params.contactAngle || 90;
    this.surfaceEnergy = params.surfaceEnergy || 0.072;
    this.hysteresis = params.hysteresis || 10;
  }

  calculateWettabilityNumber(channelWidth, surfaceTension) {
    const cosTheta = Math.cos((this.contactAngle * Math.PI) / 180);
    return (this.surfaceEnergy * cosTheta) / (surfaceTension * channelWidth);
  }

  getWettingState() {
    if (this.contactAngle < 30) return 'superhydrophilic';
    if (this.contactAngle < 90) return 'hydrophilic';
    if (this.contactAngle < 150) return 'hydrophobic';
    return 'superhydrophobic';
  }

  updateContactAngle(newAngle) {
    this.contactAngle = Math.max(0, Math.min(180, newAngle));
  }
}

class InterfaceTracker {
  constructor(params = {}) {
    this.gridResolution = params.gridResolution || 50;
  }

  trackInterface(dropletCenter, dropletRadius) {
    const points = [];
    const numPoints = 36;
    for (let i = 0; i < numPoints; i++) {
      const angle = (i / numPoints) * Math.PI * 2;
      points.push({
        x: dropletCenter.x + dropletRadius * Math.cos(angle),
        y: dropletCenter.y + dropletRadius * Math.sin(angle),
        angle: angle
      });
    }
    
    const curvature = points.map(() => 1 / dropletRadius);
    const normals = points.map(p => ({
      nx: Math.cos(p.angle),
      ny: Math.sin(p.angle)
    }));
    
    return { points, curvature, normals };
  }
}

class FlowFieldSolver {
  calculateAverageVelocity(flowRate, channelWidth) {
    const crossSectionalArea = channelWidth * channelWidth * 1e-12;
    return flowRate / crossSectionalArea;
  }

  calculateInternalCirculation(dropletRadius, externalVelocity, viscosityRatio, capillaryNumber) {
    const circulationStrength = 0.3 * externalVelocity * Math.pow(capillaryNumber, 0.4) / 
                                 (1 + 0.5 * Math.pow(viscosityRatio, 0.5));
    
    const velocityField = [];
    const gridSize = 5;
    const radius = dropletRadius;
    
    for (let i = -gridSize; i <= gridSize; i++) {
      for (let j = -gridSize; j <= gridSize; j++) {
        const x = (i / gridSize) * radius;
        const y = (j / gridSize) * radius;
        const r = Math.sqrt(x * x + y * y);
        
        if (r <= radius) {
          const theta = Math.atan2(y, x);
          const vTheta = circulationStrength * (r / radius) * (1 - Math.pow(r / radius, 2));
          velocityField.push({
            x: x,
            y: y,
            vx: -vTheta * Math.sin(theta),
            vy: vTheta * Math.cos(theta),
            r_norm: r / radius
          });
        }
      }
    }
    
    return {
      strength: circulationStrength,
      maxAngularVelocity: circulationStrength / dropletRadius,
      velocityVectors: velocityField,
      shearRate: circulationStrength / dropletRadius
    };
  }

  solveFlowField(params) {
    const { 
      continuousFlow, dispersedFlow, continuousViscosity,
      dispersedViscosity, surfaceTension, channelWidth, dropletRadius
    } = params;
    
    const totalFlow = (continuousFlow + dispersedFlow) * 1e-9 / 60;
    const averageVelocity = this.calculateAverageVelocity(totalFlow, channelWidth);
    const ca = (continuousViscosity * 1e-3 * averageVelocity) / surfaceTension;
    const re = (1000 * averageVelocity * channelWidth * 1e-6) / (continuousViscosity * 1e-3);
    const we = (1000 * averageVelocity * averageVelocity * channelWidth * 1e-6) / surfaceTension;
    
    const viscosityRatio = dispersedViscosity / continuousViscosity;
    const internalFlow = this.calculateInternalCirculation(dropletRadius * 1e-6, averageVelocity, viscosityRatio, ca);
    
    return {
      averageVelocity,
      capillaryNumber: ca,
      reynoldsNumber: re,
      weberNumber: we,
      viscosityRatio,
      internalCirculation: internalFlow
    };
  }
}

class MassTransferSolver {
  constructor(params = {}) {
    this.diffusivity = params.diffusivity || 1e-9;
  }

  calculateMixingEfficiency(params) {
    const {
      dropletSize,
      internalCirculationStrength,
      averageVelocity,
      reynoldsNumber,
      residenceTime = 2.0
    } = params;
    
    const pe = (internalCirculationStrength * dropletSize * 1e-6) / this.diffusivity;
    const sh = reynoldsNumber < 1 ? 2 + 0.6 * Math.pow(pe, 0.33) : 2 + 0.6 * Math.pow(reynoldsNumber, 0.5);
    
    const circulationTime = (Math.PI * dropletSize * 1e-6) / Math.max(internalCirculationStrength, 1e-10);
    const convectionNumber = residenceTime / Math.max(circulationTime, 0.001);
    const convectionEnhancement = 1 - Math.exp(-convectionNumber * 0.8);
    
    const normalizedCirculation = Math.min(1.0, internalCirculationStrength / Math.max(averageVelocity, 1e-10));
    
    const daNumber = (internalCirculationStrength / (dropletSize * 1e-6)) * 
                     Math.pow(dropletSize * 1e-6, 2) / this.diffusivity;
    const mixingEnhancement = 0.3 * (1 - Math.exp(-Math.sqrt(daNumber) * 0.1));
    
    const mixingEfficiency = 0.25 + 0.5 * normalizedCirculation * convectionEnhancement + 0.25 * mixingEnhancement;
    return Math.max(0.05, Math.min(0.95, mixingEfficiency));
  }

  calculateConcentrationProfile(dropletRadius, initialConcentration, time) {
    const profile = [];
    const numPoints = 20;
    const diffusionTime = Math.pow(dropletRadius, 2) / this.diffusivity;
    const dimensionlessTime = Math.min(time / diffusionTime, 1.0);
    
    for (let i = 0; i <= numPoints; i++) {
      const rNorm = i / numPoints;
      const concentration = initialConcentration * (1 - Math.exp(-5 * dimensionlessTime * (1 - rNorm * rNorm)));
      profile.push({ r_norm: rNorm, concentration });
    }
    
    return profile;
  }
}

class DropletGenerator {
  constructor(params = {}) {
    this.channelWidth = params.channelWidth || 100;
    this.wettability = new WettabilityModel(params.wettability || {});
  }

  determineGenerationMode(params) {
    const { ca, viscosityRatio, contactAngle = 90 } = params;
    
    const wettabilityEffect = Math.cos((contactAngle * Math.PI) / 180);
    
    const Ca_low = 0.001 * (1 + 0.3 * wettabilityEffect);
    const Ca_medium = 0.01 * (1 + 0.2 * wettabilityEffect);
    const lambda_critical = 5 * (1 + 0.2 * Math.abs(wettabilityEffect));
    
    function smoothTransition(x, center, width) {
      return 0.5 * (1 + Math.tanh(2 * (x - center) / width));
    }
    
    const dripToJet = smoothTransition(Math.log10(ca + 1e-10), Math.log10(Ca_medium), 0.5);
    const squeezeToDrip = smoothTransition(Math.log10(ca + 1e-10), Math.log10(Ca_low), 0.4);
    
    const viscosityEffect = smoothTransition(viscosityRatio, lambda_critical, 2);
    
    const squeezingWeight = (1 - squeezeToDrip) * (1 - viscosityEffect * 0.6);
    const drippingWeight = squeezeToDrip * (1 - dripToJet) * (1 + viscosityEffect * 0.3);
    const jettingWeight = dripToJet * (1 + viscosityEffect * 0.4);
    
    const total = squeezingWeight + drippingWeight + jettingWeight;
    const weights = {
      squeezing: squeezingWeight / total,
      dripping: drippingWeight / total,
      jetting: jettingWeight / total
    };
    
    let type;
    const maxWeight = Math.max(weights.squeezing, weights.dripping, weights.jetting);
    
    if (maxWeight > 0.5) {
      if (maxWeight === weights.squeezing) type = 'squeezing';
      else if (maxWeight === weights.dripping) type = 'dripping';
      else type = 'jetting';
    } else {
      const transitions = [];
      if (weights.squeezing > 0.15) transitions.push('squeeze');
      if (weights.dripping > 0.15) transitions.push('drip');
      if (weights.jetting > 0.15) transitions.push('jet');
      type = 'transition_' + transitions.join('_');
    }
    
    return { type, weights };
  }

  calculateDropletSize(params, modeInfo) {
    const { channelWidth, flowRatio, ca, viscosityRatio } = params;
    
    const w = modeInfo.weights;
    const squeezingSize = channelWidth * 0.8 * (1 + 1.5 * flowRatio);
    const drippingSize = channelWidth * 0.6 * Math.pow(flowRatio, 0.35) * Math.pow(ca, -0.25);
    const jettingSize = channelWidth * 0.4 * Math.pow(flowRatio, 0.5) * Math.pow(ca, -0.4);
    
    const weightedSize = w.squeezing * squeezingSize + w.dripping * drippingSize + w.jetting * jettingSize;
    
    return Math.max(channelWidth * 0.4, Math.min(channelWidth * 2.5, weightedSize));
  }

  calculateGenerationRate(params, dropletSize, modeType) {
    const { dispersedFlow } = params;
    const dropletVolume = (4/3) * Math.PI * Math.pow(dropletSize * 1e-6 / 2, 3);
    let rate = (dispersedFlow * 1e-9 / 60) / dropletVolume;
    
    if (modeType === 'jetting') rate *= 1.5;
    else if (modeType && modeType.startsWith('transition')) rate *= 1.1;
    
    return Math.max(0.1, rate);
  }
}

class MultiPhysicsSolver {
  constructor() {
    this.fieldStorage = new FieldStorage();
    this.interfaceTracker = new InterfaceTracker();
    this.flowSolver = new FlowFieldSolver();
    this.massTransferSolver = new MassTransferSolver();
    this.dropletGenerator = new DropletGenerator();
  }

  solve(params) {
    const {
      continuous_flow, dispersed_flow, continuous_viscosity = 1.0,
      dispersed_viscosity = 1.0, interfacial_tension = 0.05,
      channel_width = 100, contact_angle = 90, residence_time = 2.0
    } = params;
    
    this.dropletGenerator.wettability.updateContactAngle(contact_angle);
    
    const Qc = continuous_flow * 1e-9 / 60;
    const Qd = dispersed_flow * 1e-9 / 60;
    const flowRatio = Qd / Qc;
    
    const modeInfo = this.dropletGenerator.determineGenerationMode({
      ca: (continuous_viscosity * 1e-3 * (Qc + Qd) / (channel_width * channel_width * 1e-12)) / interfacial_tension,
      viscosityRatio: dispersed_viscosity / continuous_viscosity,
      contactAngle: contact_angle
    });
    
    const dropletSize = this.dropletGenerator.calculateDropletSize({
      channelWidth: channel_width, flowRatio,
      ca: modeInfo.weights.squeezing > 0.5 ? 0.001 : 0.01,
      viscosityRatio: dispersed_viscosity / continuous_viscosity
    }, modeInfo);
    
    const generationRate = this.dropletGenerator.calculateGenerationRate(
      { dispersedFlow: dispersed_flow }, dropletSize, modeInfo.type
    );
    
    const flowField = this.flowSolver.solveFlowField({
      continuousFlow: continuous_flow, dispersedFlow: dispersed_flow,
      continuousViscosity: continuous_viscosity, dispersedViscosity: dispersed_viscosity,
      surfaceTension: interfacial_tension, channelWidth: channel_width,
      dropletRadius: dropletSize / 2
    });
    
    const interfaceData = this.interfaceTracker.trackInterface({ x: 0, y: 0 }, dropletSize / 2);
    
    const mixingEfficiency = this.massTransferSolver.calculateMixingEfficiency({
      dropletSize, internalCirculationStrength: flowField.internalCirculation.strength,
      averageVelocity: flowField.averageVelocity, reynoldsNumber: flowField.reynoldsNumber,
      residenceTime: residence_time
    });
    
    this.fieldStorage = new FieldStorage();
    this.fieldStorage.addField(new FieldData('velocity', FieldDataType.VECTOR,
      flowField.internalCirculation.velocityVectors, { units: 'm/s', description: 'Internal velocity field' }));
    this.fieldStorage.addField(new FieldData('pressure', FieldDataType.SCALAR,
      interfaceData.curvature.map(c => interfacial_tension * c), { units: 'Pa', description: 'Laplace pressure' }));
    this.fieldStorage.addField(new FieldData('interface', FieldDataType.VECTOR,
      interfaceData.points, { units: 'm', description: 'Interface position' }));
    this.fieldStorage.addField(new FieldData('concentration', FieldDataType.SCALAR,
      this.massTransferSolver.calculateConcentrationProfile(dropletSize * 1e-6 / 2, 1.0, residence_time),
      { units: 'mol/m³', description: 'Concentration profile' }));
    
    return {
      droplet_size: dropletSize,
      mixing_efficiency: mixingEfficiency,
      generation_rate: generationRate,
      capillary_number: flowField.capillaryNumber,
      flow_ratio: flowRatio,
      generation_mode: modeInfo.type,
      mode_weights: modeInfo.weights,
      reynolds_number: flowField.reynoldsNumber,
      weber_number: flowField.weberNumber,
      wettability_number: this.dropletGenerator.wettability.calculateWettabilityNumber(channel_width * 1e-6, interfacial_tension),
      contact_angle: contact_angle,
      wetting_state: this.dropletGenerator.wettability.getWettingState(),
      velocity_field: {
        average_velocity: flowField.averageVelocity,
        recirculation_strength: flowField.internalCirculation.strength,
        max_angular_velocity: flowField.internalCirculation.maxAngularVelocity,
        shear_rate: flowField.internalCirculation.shearRate,
        reynolds_number: flowField.reynoldsNumber,
        velocity_vectors: flowField.internalCirculation.velocityVectors
      },
      interface_data: interfaceData,
      field_storage: this.fieldStorage.toJSON()
    };
  }
}

const solver = new MultiPhysicsSolver();

self.onmessage = function(e) {
  const { task, params, id } = e.data;
  
  switch (task) {
    case 'calculate':
      try {
        const startTime = performance.now();
        const result = solver.solve(params);
        const computeTime = performance.now() - startTime;
        
        self.postMessage({ id, success: true, result, computeTime });
      } catch (error) {
        self.postMessage({ id, success: false, error: error.message });
      }
      break;
      
    case 'batchCalculate':
      try {
        const results = [];
        const totalStart = performance.now();
        
        for (const p of params) {
          const startTime = performance.now();
          const result = solver.solve(p);
          const computeTime = performance.now() - startTime;
          results.push({ result, computeTime });
        }
        
        self.postMessage({ id, success: true, results, totalComputeTime: performance.now() - totalStart });
      } catch (error) {
        self.postMessage({ id, success: false, error: error.message });
      }
      break;
      
    default:
      self.postMessage({ id, success: false, error: `Unknown task: ${task}` });
  }
};
