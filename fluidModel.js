function calculateDropletSize(params) {
  const { 
    continuous_flow, 
    dispersed_flow, 
    continuous_viscosity = 1.0,
    dispersed_viscosity = 1.0,
    interfacial_tension = 0.05,
    channel_width = 100
  } = params;

  const Qc = continuous_flow * 1e-9 / 60;
  const Qd = dispersed_flow * 1e-9 / 60;
  const flowRatio = Qd / Qc;
  
  const channelVelocity = (Qc + Qd) / (channel_width * channel_width * 1e-12);
  const Ca = (continuous_viscosity * 1e-3 * channelVelocity) / interfacial_tension;
  const viscosityRatio = dispersed_viscosity / continuous_viscosity;
  
  const generationMode = determineGenerationMode(Ca, viscosityRatio);
  
  let dropletSize;
  
  if (generationMode.type === 'squeezing') {
    dropletSize = calculateSqueezingMode(channel_width, flowRatio);
  } else if (generationMode.type === 'dripping') {
    dropletSize = calculateDrippingMode(channel_width, flowRatio, Ca, viscosityRatio);
  } else if (generationMode.type === 'jetting') {
    dropletSize = calculateJettingMode(channel_width, flowRatio, Ca, viscosityRatio);
  } else {
    dropletSize = calculateTransitionMode(channel_width, flowRatio, Ca, viscosityRatio, generationMode);
  }
  
  const minSize = channel_width * 0.4;
  const maxSize = channel_width * 2.5;
  dropletSize = Math.max(minSize, Math.min(maxSize, dropletSize));
  
  return dropletSize;
}

function determineGenerationMode(Ca, viscosityRatio) {
  const Ca_transition_center = 0.01;
  const Ca_transition_width = 0.005;
  const lambda_critical = 5;
  const lambda_transition_width = 2;
  
  function smoothTransition(x, center, width) {
    return 0.5 * (1 + Math.tanh(2 * (x - center) / width));
  }
  
  const dripToJet = smoothTransition(Math.log10(Ca + 1e-10), Math.log10(Ca_transition_center), Math.log10(1 + Ca_transition_width / Ca_transition_center));
  const squeezeToDrip = smoothTransition(Math.log10(Ca + 1e-10), Math.log10(Ca_transition_center * 0.3), 0.5);
  
  const viscosityEffect = smoothTransition(viscosityRatio, lambda_critical, lambda_transition_width);
  
  const squeezingWeight = (1 - squeezeToDrip) * (1 - viscosityEffect * 0.7);
  const drippingWeight = squeezeToDrip * (1 - dripToJet) * (1 + viscosityEffect * 0.3);
  const jettingWeight = dripToJet * (1 + viscosityEffect * 0.5);
  
  const total = squeezingWeight + drippingWeight + jettingWeight;
  const weights = {
    squeezing: squeezingWeight / total,
    dripping: drippingWeight / total,
    jetting: jettingWeight / total
  };
  
  let type;
  const maxWeight = Math.max(weights.squeezing, weights.dripping, weights.jetting);
  const weightThreshold = 0.5;
  
  if (maxWeight > weightThreshold) {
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
  
  return {
    type: type,
    weights: weights,
    Ca: Ca,
    viscosityRatio: viscosityRatio
  };
}

function calculateSqueezingMode(channel_width, flowRatio) {
  const baseSize = channel_width * 0.8;
  const flowFactor = 1 + 1.5 * flowRatio;
  return baseSize * flowFactor;
}

function calculateDrippingMode(channel_width, flowRatio, Ca, viscosityRatio) {
  const baseSize = channel_width * 0.6;
  const flowFactor = Math.pow(flowRatio, 0.35);
  const capillaryFactor = Math.pow(Ca, -0.25);
  const viscosityFactor = Math.pow(viscosityRatio, 0.15);
  return baseSize * flowFactor * capillaryFactor * viscosityFactor;
}

function calculateJettingMode(channel_width, flowRatio, Ca, viscosityRatio) {
  const baseSize = channel_width * 0.4;
  const flowFactor = Math.pow(flowRatio, 0.5);
  const capillaryFactor = Math.pow(Ca, -0.4);
  const viscosityFactor = Math.pow(viscosityRatio, 0.25);
  return baseSize * flowFactor * capillaryFactor * viscosityFactor;
}

function calculateTransitionMode(channel_width, flowRatio, Ca, viscosityRatio, modeInfo) {
  const squeezeSize = calculateSqueezingMode(channel_width, flowRatio);
  const dripSize = calculateDrippingMode(channel_width, flowRatio, Ca, viscosityRatio);
  const jetSize = calculateJettingMode(channel_width, flowRatio, Ca, viscosityRatio);
  
  const w = modeInfo.weights;
  return w.squeezing * squeezeSize + w.dripping * dripSize + w.jetting * jetSize;
}

function calculateInternalVelocityField(params, dropletSize) {
  const { 
    continuous_flow, 
    dispersed_flow,
    continuous_viscosity = 1.0,
    dispersed_viscosity = 1.0,
    interfacial_tension = 0.05,
    channel_width = 100
  } = params;
  
  const Qc = continuous_flow * 1e-9 / 60;
  const Qd = dispersed_flow * 1e-9 / 60;
  const totalFlow = Qc + Qd;
  const averageVelocity = totalFlow / (channel_width * channel_width * 1e-12);
  
  const Ca = (continuous_viscosity * 1e-3 * averageVelocity) / interfacial_tension;
  const viscosityRatio = dispersed_viscosity / continuous_viscosity;
  
  const recirculationStrength = 0.25 * averageVelocity / (1 + 0.4 * Math.pow(viscosityRatio, 0.4) + 0.08 * Math.pow(continuous_viscosity, 1.5));
  
  const velocityField = {
    average_velocity: averageVelocity,
    recirculation_strength: recirculationStrength,
    max_angular_velocity: recirculationStrength / (dropletSize / 2),
    shear_rate: averageVelocity / dropletSize,
    reynolds_number: (averageVelocity * dropletSize * 1e-6) / (continuous_viscosity * 1e-6),
    velocity_vectors: generateVelocityVectors(dropletSize, recirculationStrength)
  };
  
  return velocityField;
}

function generateVelocityVectors(dropletSize, recirculationStrength) {
  const vectors = [];
  const gridSize = 5;
  const radius = dropletSize / 2;
  
  for (let i = -gridSize; i <= gridSize; i++) {
    for (let j = -gridSize; j <= gridSize; j++) {
      const x = (i / gridSize) * radius;
      const y = (j / gridSize) * radius;
      const r = Math.sqrt(x * x + y * y);
      
      if (r <= radius) {
        const theta = Math.atan2(y, x);
        const v_theta = recirculationStrength * (r / radius) * (1 - Math.pow(r / radius, 2));
        const vx = -v_theta * Math.sin(theta);
        const vy = v_theta * Math.cos(theta);
        
        vectors.push({ x, y, vx, vy, r_norm: r / radius });
      }
    }
  }
  
  return vectors;
}

function calculateMixingEfficiency(params, dropletSize, velocityField, residenceTime = 2.0) {
  const { 
    continuous_flow, 
    dispersed_flow,
    continuous_viscosity = 1.0,
    dispersed_viscosity = 1.0
  } = params;
  
  const molecularDiffusivity = 1e-9;
  
  const recirculationStrength = velocityField.recirculation_strength;
  const averageVelocity = velocityField.average_velocity;
  
  const normalizedRecirculation = Math.min(1.0, recirculationStrength / Math.max(averageVelocity, 1e-10));
  
  const baseMixing = 0.3;
  const recirculationContribution = 0.5 * normalizedRecirculation;
  
  const shearRate = recirculationStrength / (dropletSize * 1e-6);
  const daNumber = shearRate * Math.pow(dropletSize * 1e-6, 2) / molecularDiffusivity;
  const mixingEnhancement = 0.2 * (1 - Math.exp(-Math.sqrt(daNumber) * 0.05));
  
  const viscosityRatio = dispersed_viscosity / continuous_viscosity;
  const viscosityCorrection = 1 / (1 + 0.25 * Math.pow(viscosityRatio, 0.5));
  
  const flowRatio = dispersed_flow / continuous_flow;
  const optimalRatio = 0.25;
  const ratioPenalty = Math.exp(-Math.pow((flowRatio - optimalRatio) / 0.4, 2));
  
  let mixingEfficiency = (baseMixing + recirculationContribution + mixingEnhancement) * viscosityCorrection * (0.7 + 0.3 * ratioPenalty);
  
  mixingEfficiency = Math.max(0.1, Math.min(0.95, mixingEfficiency));
  
  return mixingEfficiency;
}

function calculateGenerationRate(params) {
  const { continuous_flow, dispersed_flow, channel_width = 100, continuous_viscosity = 1.0, interfacial_tension = 0.05 } = params;
  const dropletSize = calculateDropletSize(params);
  
  const Qc = continuous_flow * 1e-9 / 60;
  const channelVelocity = Qc / (channel_width * channel_width * 1e-12);
  const Ca = (continuous_viscosity * 1e-3 * channelVelocity) / interfacial_tension;
  const modeInfo = determineGenerationMode(Ca, params.dispersed_viscosity / continuous_viscosity);
  
  const dropletVolume = (4/3) * Math.PI * Math.pow(dropletSize * 1e-6 / 2, 3);
  let generationRate = (dispersed_flow * 1e-9 / 60) / dropletVolume;
  
  if (modeInfo.type === 'jetting') {
    generationRate *= 1.5;
  } else if (modeInfo.type.startsWith('transition')) {
    generationRate *= 1.1;
  }
  
  return Math.max(0.1, generationRate);
}

function calculateFluidDynamics(params) {
  const dropletSize = calculateDropletSize(params);
  const velocityField = calculateInternalVelocityField(params, dropletSize);
  const mixingEfficiency = calculateMixingEfficiency(params, dropletSize, velocityField);
  const generationRate = calculateGenerationRate(params);
  
  const Qc = params.continuous_flow * 1e-9 / 60;
  const channelVelocity = Qc / ((params.channel_width || 100) * (params.channel_width || 100) * 1e-12);
  const Ca = ((params.continuous_viscosity || 1.0) * 1e-3 * channelVelocity) / (params.interfacial_tension || 0.05);
  const modeInfo = determineGenerationMode(Ca, (params.dispersed_viscosity || 1.0) / (params.continuous_viscosity || 1.0));
  
  return {
    droplet_size: dropletSize,
    mixing_efficiency: mixingEfficiency,
    generation_rate: generationRate,
    capillary_number: Ca,
    flow_ratio: params.dispersed_flow / params.continuous_flow,
    generation_mode: modeInfo.type,
    mode_weights: modeInfo.weights,
    velocity_field: {
      average_velocity: velocityField.average_velocity,
      recirculation_strength: velocityField.recirculation_strength,
      max_angular_velocity: velocityField.max_angular_velocity,
      shear_rate: velocityField.shear_rate,
      reynolds_number: velocityField.reynolds_number,
      velocity_vectors: velocityField.velocity_vectors
    }
  };
}

module.exports = {
  calculateDropletSize,
  calculateMixingEfficiency,
  calculateGenerationRate,
  calculateFluidDynamics,
  calculateInternalVelocityField,
  determineGenerationMode
};
