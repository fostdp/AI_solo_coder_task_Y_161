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

  toJSON() {
    return {
      name: this.name,
      type: this.type,
      data: this.data,
      metadata: this.metadata
    };
  }

  static fromJSON(json) {
    return new FieldData(json.name, json.type, json.data, json.metadata);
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

  getField(name) {
    return this.fields.get(name);
  }

  removeField(name) {
    this.fields.delete(name);
    return this;
  }

  getAllFields() {
    return Array.from(this.fields.values());
  }

  saveSnapshot(timestamp = Date.now()) {
    const snapshot = {
      timestamp,
      fields: this.getAllFields().map(f => f.toJSON())
    };
    this.history.push(snapshot);
    return snapshot;
  }

  getSnapshot(index) {
    return this.history[index];
  }

  getLatestSnapshot() {
    return this.history[this.history.length - 1];
  }

  toJSON() {
    return {
      fields: this.getAllFields().map(f => f.toJSON()),
      history: this.history
    };
  }

  static fromJSON(json) {
    const storage = new FieldStorage();
    json.fields.forEach(f => storage.addField(FieldData.fromJSON(f)));
    storage.history = json.history || [];
    return storage;
  }
}

class WettabilityModel {
  constructor(params = {}) {
    this.contactAngle = params.contactAngle || 90;
    this.surfaceEnergy = params.surfaceEnergy || 0.072;
    this.hysteresis = params.hysteresis || 10;
    this.advancingAngle = this.contactAngle + this.hysteresis / 2;
    this.recedingAngle = this.contactAngle - this.hysteresis / 2;
  }

  calculateWettabilityNumber(channelWidth, surfaceTension) {
    const cosTheta = Math.cos((this.contactAngle * Math.PI) / 180);
    return (this.surfaceEnergy * cosTheta) / (surfaceTension * channelWidth);
  }

  calculateAdhesionForce(contactArea, surfaceTension) {
    const cosTheta = Math.cos((this.contactAngle * Math.PI) / 180);
    return surfaceTension * contactArea * cosTheta;
  }

  getWettingState() {
    if (this.contactAngle < 30) return 'superhydrophilic';
    if (this.contactAngle < 90) return 'hydrophilic';
    if (this.contactAngle < 150) return 'hydrophobic';
    return 'superhydrophobic';
  }

  updateContactAngle(newAngle) {
    this.contactAngle = Math.max(0, Math.min(180, newAngle));
    this.advancingAngle = this.contactAngle + this.hysteresis / 2;
    this.recedingAngle = this.contactAngle - this.hysteresis / 2;
  }
}

class InterfaceTracker {
  constructor(params = {}) {
    this.gridResolution = params.gridResolution || 50;
    this.interfacePoints = [];
    this.curvature = [];
    this.normalVectors = [];
  }

  calculateInterfacePoints(dropletCenter, dropletRadius, numPoints = 36) {
    const points = [];
    for (let i = 0; i < numPoints; i++) {
      const angle = (i / numPoints) * Math.PI * 2;
      points.push({
        x: dropletCenter.x + dropletRadius * Math.cos(angle),
        y: dropletCenter.y + dropletRadius * Math.sin(angle),
        angle: angle
      });
    }
    this.interfacePoints = points;
    return points;
  }

  calculateCurvature(dropletRadius) {
    this.curvature = this.interfacePoints.map(() => 1 / dropletRadius);
    return this.curvature;
  }

  calculateNormalVectors() {
    this.normalVectors = this.interfacePoints.map(p => ({
      nx: Math.cos(p.angle),
      ny: Math.sin(p.angle)
    }));
    return this.normalVectors;
  }

  calculateSurfaceTensionEffect(surfaceTension, curvature) {
    return surfaceTension * curvature;
  }

  trackInterface(dropletCenter, dropletRadius) {
    this.calculateInterfacePoints(dropletCenter, dropletRadius);
    this.calculateCurvature(dropletRadius);
    this.calculateNormalVectors();
    return {
      points: this.interfacePoints,
      curvature: this.curvature,
      normals: this.normalVectors
    };
  }
}

class FlowFieldSolver {
  constructor(params = {}) {
    this.viscosityRatio = params.viscosityRatio || 1;
    this.densityRatio = params.densityRatio || 1;
    this.channelGeometry = params.channelGeometry || { width: 100, height: 100 };
  }

  calculateAverageVelocity(flowRate, channelWidth) {
    const crossSectionalArea = channelWidth * channelWidth * 1e-12;
    return flowRate / crossSectionalArea;
  }

  calculateCapillaryNumber(velocity, viscosity, surfaceTension) {
    return (viscosity * velocity) / surfaceTension;
  }

  calculateReynoldsNumber(velocity, lengthScale, viscosity, density = 1000) {
    return (density * velocity * lengthScale) / viscosity;
  }

  calculateWeberNumber(velocity, lengthScale, surfaceTension, density = 1000) {
    return (density * velocity * velocity * lengthScale) / surfaceTension;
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
      continuousFlow, 
      dispersedFlow, 
      continuousViscosity,
      dispersedViscosity,
      surfaceTension,
      channelWidth,
      dropletRadius
    } = params;
    
    const totalFlow = (continuousFlow + dispersedFlow) * 1e-9 / 60;
    const averageVelocity = this.calculateAverageVelocity(totalFlow, channelWidth);
    const ca = this.calculateCapillaryNumber(averageVelocity, continuousViscosity * 1e-3, surfaceTension);
    const re = this.calculateReynoldsNumber(averageVelocity, channelWidth * 1e-6, continuousViscosity * 1e-3);
    const we = this.calculateWeberNumber(averageVelocity, channelWidth * 1e-6, surfaceTension);
    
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
    this.schmidtNumber = params.schmidtNumber || 1000;
  }

  calculatePecletNumber(velocity, lengthScale, diffusivity) {
    return (velocity * lengthScale) / diffusivity;
  }

  calculateSherwoodNumber(pecletNumber, reynoldsNumber) {
    if (reynoldsNumber < 1) {
      return 2 + 0.6 * Math.pow(pecletNumber, 0.33);
    }
    return 2 + 0.6 * Math.pow(reynoldsNumber, 0.5) * Math.pow(this.schmidtNumber, 0.33);
  }

  calculateMassTransferCoefficient(sherwoodNumber, diffusivity, lengthScale) {
    return (sherwoodNumber * diffusivity) / lengthScale;
  }

  calculateMixingEfficiency(params) {
    const {
      dropletSize,
      internalCirculationStrength,
      averageVelocity,
      reynoldsNumber,
      residenceTime = 2.0
    } = params;
    
    const dropletRadius = dropletSize * 1e-6 / 2;
    
    const pe = this.calculatePecletNumber(
      internalCirculationStrength,
      dropletSize * 1e-6,
      this.diffusivity
    );
    
    const sh = this.calculateSherwoodNumber(pe, reynoldsNumber);
    const k = this.calculateMassTransferCoefficient(sh, this.diffusivity, dropletSize * 1e-6);
    
    const circulationTime = (Math.PI * dropletSize * 1e-6) / Math.max(internalCirculationStrength, 1e-10);
    const convectionNumber = residenceTime / Math.max(circulationTime, 0.001);
    const convectionEnhancement = 1 - Math.exp(-convectionNumber * 0.8);
    
    const normalizedCirculation = Math.min(1.0, internalCirculationStrength / Math.max(averageVelocity, 1e-10));
    
    const daNumber = (internalCirculationStrength / (dropletSize * 1e-6)) * 
                     Math.pow(dropletSize * 1e-6, 2) / this.diffusivity;
    const mixingEnhancement = 0.3 * (1 - Math.exp(-Math.sqrt(daNumber) * 0.1));
    
    const baseMixing = 0.25;
    let mixingEfficiency = baseMixing + 0.5 * normalizedCirculation * convectionEnhancement + 0.25 * mixingEnhancement;
    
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
    this.junctionType = params.junctionType || 'T-junction';
    this.wettability = new WettabilityModel(params.wettability || {});
  }

  determineGenerationMode(params) {
    const { ca, viscosityRatio, contactAngle = 90 } = params;
    
    const wettabilityEffect = Math.cos((contactAngle * Math.PI) / 180);
    
    const Ca_low = 0.001 * (1 + 0.3 * wettabilityEffect);
    const Ca_medium = 0.01 * (1 + 0.2 * wettabilityEffect);
    const Ca_high = 0.1 * (1 + 0.1 * wettabilityEffect);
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
    const threshold = 0.5;
    
    if (maxWeight > threshold) {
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
    
    return { type, weights, ca, viscosityRatio, contactAngle };
  }

  calculateDropletSize(params, modeInfo) {
    const { channelWidth, flowRatio, ca, viscosityRatio } = params;
    
    function squeezingMode() {
      const baseSize = channelWidth * 0.8;
      const flowFactor = 1 + 1.5 * flowRatio;
      return baseSize * flowFactor;
    }
    
    function drippingMode() {
      const baseSize = channelWidth * 0.6;
      const flowFactor = Math.pow(flowRatio, 0.35);
      const capillaryFactor = Math.pow(ca, -0.25);
      const viscosityFactor = Math.pow(viscosityRatio, 0.15);
      return baseSize * flowFactor * capillaryFactor * viscosityFactor;
    }
    
    function jettingMode() {
      const baseSize = channelWidth * 0.4;
      const flowFactor = Math.pow(flowRatio, 0.5);
      const capillaryFactor = Math.pow(ca, -0.4);
      const viscosityFactor = Math.pow(viscosityRatio, 0.25);
      return baseSize * flowFactor * capillaryFactor * viscosityFactor;
    }
    
    const w = modeInfo.weights;
    const weightedSize = w.squeezing * squeezingMode() + 
                        w.dripping * drippingMode() + 
                        w.jetting * jettingMode();
    
    const minSize = channelWidth * 0.4;
    const maxSize = channelWidth * 2.5;
    return Math.max(minSize, Math.min(maxSize, weightedSize));
  }

  calculateGenerationRate(params, dropletSize, modeType) {
    const { dispersedFlow } = params;
    const dropletVolume = (4/3) * Math.PI * Math.pow(dropletSize * 1e-6 / 2, 3);
    let rate = (dispersedFlow * 1e-9 / 60) / dropletVolume;
    
    if (modeType === 'jetting') rate *= 1.5;
    else if (modeType.startsWith('transition')) rate *= 1.1;
    
    return Math.max(0.1, rate);
  }
}

class MultiPhysicsSolver {
  constructor(params = {}) {
    this.fieldStorage = new FieldStorage();
    this.interfaceTracker = new InterfaceTracker(params.interfaceTracker || {});
    this.flowSolver = new FlowFieldSolver(params.flowSolver || {});
    this.massTransferSolver = new MassTransferSolver(params.massTransfer || {});
    this.dropletGenerator = new DropletGenerator(params.dropletGenerator || {});
  }

  solve(params) {
    const {
      continuous_flow,
      dispersed_flow,
      continuous_viscosity = 1.0,
      dispersed_viscosity = 1.0,
      interfacial_tension = 0.05,
      channel_width = 100,
      contact_angle = 90,
      residence_time = 2.0
    } = params;
    
    this.dropletGenerator.wettability.updateContactAngle(contact_angle);
    
    const Qc = continuous_flow * 1e-9 / 60;
    const Qd = dispersed_flow * 1e-9 / 60;
    const flowRatio = Qd / Qc;
    const totalFlow = Qc + Qd;
    const averageVelocity = totalFlow / (channel_width * channel_width * 1e-12);
    const ca = (continuous_viscosity * 1e-3 * averageVelocity) / interfacial_tension;
    const viscosityRatio = dispersed_viscosity / continuous_viscosity;
    
    const modeInfo = this.dropletGenerator.determineGenerationMode({
      ca,
      viscosityRatio,
      contactAngle: contact_angle
    });
    
    const dropletSize = this.dropletGenerator.calculateDropletSize({
      channelWidth: channel_width,
      flowRatio,
      ca,
      viscosityRatio
    }, modeInfo);
    
    const generationRate = this.dropletGenerator.calculateGenerationRate(
      { dispersedFlow: dispersed_flow },
      dropletSize,
      modeInfo.type
    );
    
    const flowField = this.flowSolver.solveFlowField({
      continuousFlow: continuous_flow,
      dispersedFlow: dispersed_flow,
      continuousViscosity: continuous_viscosity,
      dispersedViscosity: dispersed_viscosity,
      surfaceTension: interfacial_tension,
      channelWidth: channel_width,
      dropletRadius: dropletSize / 2
    });
    
    const interfaceData = this.interfaceTracker.trackInterface(
      { x: 0, y: 0 },
      dropletSize / 2
    );
    
    const mixingEfficiency = this.massTransferSolver.calculateMixingEfficiency({
      dropletSize,
      internalCirculationStrength: flowField.internalCirculation.strength,
      averageVelocity: flowField.averageVelocity,
      reynoldsNumber: flowField.reynoldsNumber,
      residenceTime: residence_time
    });
    
    this.fieldStorage.addField(new FieldData(
      'velocity',
      FieldDataType.VECTOR,
      flowField.internalCirculation.velocityVectors,
      { units: 'm/s', description: 'Internal velocity field' }
    ));
    
    this.fieldStorage.addField(new FieldData(
      'pressure',
      FieldDataType.SCALAR,
      interfaceData.curvature.map(c => interfacial_tension * c),
      { units: 'Pa', description: 'Laplace pressure' }
    ));
    
    this.fieldStorage.addField(new FieldData(
      'interface',
      FieldDataType.VECTOR,
      interfaceData.points,
      { units: 'm', description: 'Interface position' }
    ));
    
    this.fieldStorage.addField(new FieldData(
      'concentration',
      FieldDataType.SCALAR,
      this.massTransferSolver.calculateConcentrationProfile(dropletSize * 1e-6 / 2, 1.0, residence_time),
      { units: 'mol/m³', description: 'Concentration profile' }
    ));
    
    const wettabilityNumber = this.dropletGenerator.wettability.calculateWettabilityNumber(
      channel_width * 1e-6,
      interfacial_tension
    );
    
    const result = {
      droplet_size: dropletSize,
      mixing_efficiency: mixingEfficiency,
      generation_rate: generationRate,
      capillary_number: ca,
      flow_ratio: flowRatio,
      generation_mode: modeInfo.type,
      mode_weights: modeInfo.weights,
      reynolds_number: flowField.reynoldsNumber,
      weber_number: flowField.weberNumber,
      wettability_number: wettabilityNumber,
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
      interface_data: {
        points: interfaceData.points,
        curvature: interfaceData.curvature,
        normals: interfaceData.normals
      },
      field_storage: this.fieldStorage.toJSON()
    };
    
    return result;
  }

  saveFieldSnapshot() {
    return this.fieldStorage.saveSnapshot();
  }

  getFieldData(fieldName) {
    return this.fieldStorage.getField(fieldName);
  }
}

module.exports = {
  MultiPhysicsSolver,
  WettabilityModel,
  InterfaceTracker,
  FlowFieldSolver,
  MassTransferSolver,
  DropletGenerator,
  FieldData,
  FieldStorage,
  FieldDataType
};
