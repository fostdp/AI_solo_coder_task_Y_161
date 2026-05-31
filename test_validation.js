const http = require('http');

function postRequest(path, data) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(data);
    const options = {
      hostname: 'localhost',
      port: 8080,
      path: path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

function getRequest(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 8080,
      path: path,
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.end();
  });
}

const testResults = {
  passed: 0,
  failed: 0,
  total: 0,
  assertions: [],
  failedCases: []
};

function assert(condition, testName, details = '') {
  testResults.total++;
  if (condition) {
    testResults.passed++;
    testResults.assertions.push({ name: testName, status: 'PASS', details });
  } else {
    testResults.failed++;
    testResults.assertions.push({ name: testName, status: 'FAIL', details });
    testResults.failedCases.push({ test: testName, error: details });
  }
}

async function runTests() {
  console.log('='.repeat(60));
  console.log('微流体模拟器功能测试验证');
  console.log('='.repeat(60));
  console.log();

  try {
    await test1_DispersedFlowVsDropletSize();
    console.log();
    await test2_ViscosityVsInternalCirculation();
    console.log();
    await test3_SnapshotVelocityField();
    console.log();
    await test4_EdgeCases();
    
    printReport();
  } catch (error) {
    console.error('测试执行失败:', error.message);
    process.exit(1);
  }
}

async function test1_DispersedFlowVsDropletSize() {
  console.log('测试1: 分散相流量从1到10μL/min变化时液滴尺寸变化');
  console.log('-'.repeat(60));
  
  const baseParams = {
    continuous_flow: 10,
    continuous_viscosity: 1.0,
    dispersed_viscosity: 1.0,
    interfacial_tension: 0.05,
    channel_width: 100
  };
  
  const flowRates = [1, 2, 4, 6, 8, 10];
  const results = [];
  
  for (const Qd of flowRates) {
    const params = { ...baseParams, dispersed_flow: Qd };
    const response = await postRequest('/api/calculate', params);
    results.push({ Qd, dropletSize: response.droplet_size });
    console.log(`  分散相流量=${Qd} μL/min → 液滴尺寸=${response.droplet_size.toFixed(2)} μm`);
  }
  
  let isIncreasing = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].dropletSize <= results[i-1].dropletSize) {
      isIncreasing = false;
      break;
    }
  }
  
  assert(
    isIncreasing,
    '分散相流量增加时液滴尺寸单调递增',
    `流量范围: ${flowRates.join('→')} μL/min，尺寸变化: ${results.map(r => r.dropletSize.toFixed(1)).join('→')} μm`
  );
  
  const firstSize = results[0].dropletSize;
  const lastSize = results[results.length - 1].dropletSize;
  const increaseRatio = lastSize / firstSize;
  
  assert(
    increaseRatio > 1.5,
    '分散相流量从1到10时液滴尺寸增加50%以上',
    `尺寸增加比例: ${((increaseRatio - 1) * 100).toFixed(1)}% (${firstSize.toFixed(1)}→${lastSize.toFixed(1)} μm)`
  );
  
  assert(
    lastSize < baseParams.channel_width * 2.5,
    '液滴尺寸不超过通道宽度的2.5倍',
    `最大尺寸=${lastSize.toFixed(1)} μm，通道宽度=${baseParams.channel_width} μm，上限=${baseParams.channel_width * 2.5} μm`
  );
}

async function test2_ViscosityVsInternalCirculation() {
  console.log('测试2: 连续相粘度从1到10cP变化时内循环强度变化');
  console.log('-'.repeat(60));
  
  const baseParams = {
    continuous_flow: 10,
    dispersed_flow: 2,
    dispersed_viscosity: 1.0,
    interfacial_tension: 0.05,
    channel_width: 100
  };
  
  const viscosities = [1, 2, 4, 6, 8, 10];
  const results = [];
  
  for (const visc of viscosities) {
    const params = { ...baseParams, continuous_viscosity: visc };
    const response = await postRequest('/api/calculate', params);
    results.push({ 
      visc, 
      recirculation: response.velocity_field.recirculation_strength,
      mixingEff: response.mixing_efficiency
    });
    console.log(`  粘度=${visc} cP → 内循环强度=${response.velocity_field.recirculation_strength.toExponential(2)} m/s, 混合效率=${(response.mixing_efficiency * 100).toFixed(1)}%`);
  }
  
  let isDecreasing = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].recirculation >= results[i-1].recirculation) {
      isDecreasing = false;
      break;
    }
  }
  
  assert(
    isDecreasing,
    '连续相粘度增加时内循环强度单调递减',
    `粘度范围: ${viscosities.join('→')} cP，内循环强度变化: ${results.map(r => r.recirculation.toExponential(2)).join('→')} m/s`
  );
  
  const firstRecirc = results[0].recirculation;
  const lastRecirc = results[results.length - 1].recirculation;
  const decreaseRatio = 1 - lastRecirc / firstRecirc;
  
  assert(
    decreaseRatio > 0.3,
    '粘度从1到10cP时内循环强度减弱30%以上',
    `减弱比例: ${(decreaseRatio * 100).toFixed(1)}% (${firstRecirc.toExponential(2)}→${lastRecirc.toExponential(2)} m/s)`
  );
  
  assert(
    results[results.length - 1].mixingEff < results[0].mixingEff,
    '内循环减弱时混合效率下降',
    `混合效率变化: ${(results[0].mixingEff * 100).toFixed(1)}%→${(results[results.length - 1].mixingEff * 100).toFixed(1)}%`
  );
}

async function test3_SnapshotVelocityField() {
  console.log('测试3: 后端液滴快照是否包含速度矢量数据');
  console.log('-'.repeat(60));
  
  const params = {
    continuous_flow: 10,
    dispersed_flow: 2,
    continuous_viscosity: 1.0,
    dispersed_viscosity: 1.0,
    interfacial_tension: 0.05,
    channel_width: 100
  };
  
  console.log('  步骤1: 保存流体参数...');
  const paramResponse = await postRequest('/api/params', params);
  const paramId = paramResponse.id;
  console.log(`  参数已保存，ID: ${paramId}`);
  
  console.log('  步骤2: 计算流体动力学...');
  const calcResponse = await postRequest('/api/calculate', params);
  
  console.log('  步骤3: 保存包含速度场的快照...');
  const snapshotData = {
    param_id: paramId,
    droplet_size: calcResponse.droplet_size,
    mixing_efficiency: calcResponse.mixing_efficiency,
    generation_rate: calcResponse.generation_rate,
    generation_mode: calcResponse.generation_mode,
    capillary_number: calcResponse.capillary_number,
    velocity_field: calcResponse.velocity_field
  };
  
  const snapshotResponse = await postRequest('/api/snapshot', snapshotData);
  const snapshotId = snapshotResponse.id;
  console.log(`  快照已保存，ID: ${snapshotId}`);
  
  console.log('  步骤4: 从后端读取快照列表...');
  const snapshots = await getRequest('/api/snapshots?limit=5');
  const savedSnapshot = snapshots.find(s => s.id === snapshotId);
  
  assert(
    savedSnapshot !== undefined,
    '保存的快照可以从后端读取',
    `请求的快照ID=${snapshotId}，返回的快照数量=${snapshots.length}`
  );
  
  assert(
    calcResponse.velocity_field !== undefined,
    'API返回包含velocity_field字段',
    `响应字段: ${Object.keys(calcResponse).join(', ')}`
  );
  
  assert(
    calcResponse.velocity_field.recirculation_strength !== undefined,
    'velocity_field包含recirculation_strength',
    `velocity_field字段: ${Object.keys(calcResponse.velocity_field).join(', ')}`
  );
  
  assert(
    calcResponse.velocity_field.velocity_vectors !== undefined,
    'velocity_field包含velocity_vectors数组',
    `velocity_vectors存在: ${Array.isArray(calcResponse.velocity_field.velocity_vectors)}`
  );
  
  assert(
    calcResponse.velocity_field.velocity_vectors.length > 0,
    'velocity_vectors包含至少一个速度矢量',
    `矢量数量: ${calcResponse.velocity_field.velocity_vectors.length}`
  );
  
  const firstVector = calcResponse.velocity_field.velocity_vectors[0];
  assert(
    firstVector.vx !== undefined && firstVector.vy !== undefined,
    '速度矢量包含vx和vy分量',
    `矢量字段: ${Object.keys(firstVector).join(', ')}`
  );
  
  assert(
    calcResponse.generation_mode !== undefined,
    'API返回包含generation_mode字段',
    `生成模式: ${calcResponse.generation_mode}`
  );
  
  assert(
    savedSnapshot && savedSnapshot.generation_mode !== null,
    '快照数据库存储generation_mode',
    `保存的模式: ${savedSnapshot?.generation_mode}`
  );
}

async function test4_EdgeCases() {
  console.log('测试4: 边界条件验证');
  console.log('-'.repeat(60));
  
  const extremeParams = [
    {
      name: '极低分散相流量 (0.5μL/min)',
      params: { continuous_flow: 10, dispersed_flow: 0.5, continuous_viscosity: 1.0, dispersed_viscosity: 1.0, interfacial_tension: 0.05, channel_width: 100 }
    },
    {
      name: '极高连续相流量 (50μL/min)',
      params: { continuous_flow: 50, dispersed_flow: 2, continuous_viscosity: 1.0, dispersed_viscosity: 1.0, interfacial_tension: 0.05, channel_width: 100 }
    },
    {
      name: '高粘度比 (1:10)',
      params: { continuous_flow: 10, dispersed_flow: 2, continuous_viscosity: 1.0, dispersed_viscosity: 10.0, interfacial_tension: 0.05, channel_width: 100 }
    }
  ];
  
  for (const testCase of extremeParams) {
    console.log(`  测试: ${testCase.name}...`);
    const response = await postRequest('/api/calculate', testCase.params);
    
    assert(
      response.droplet_size > testCase.params.channel_width * 0.3 &&
      response.droplet_size < testCase.params.channel_width * 3.0,
      `边界条件下液滴尺寸在合理范围内 [${testCase.name}]`,
      `尺寸=${response.droplet_size.toFixed(1)} μm, 通道=${testCase.params.channel_width} μm`
    );
    
    assert(
      response.mixing_efficiency >= 0.01 && response.mixing_efficiency <= 0.99,
      `边界条件下混合效率在有效范围内 [${testCase.name}]`,
      `效率=${(response.mixing_efficiency * 100).toFixed(1)}%`
    );
    
    assert(
      response.velocity_field && response.velocity_field.recirculation_strength > 0,
      `边界条件下速度场正确计算 [${testCase.name}]`,
      `内循环强度=${response.velocity_field.recirculation_strength.toExponential(2)} m/s`
    );
    
    console.log(`    ✓ 液滴尺寸=${response.droplet_size.toFixed(1)} μm, 模式=${response.generation_mode}, 效率=${(response.mixing_efficiency * 100).toFixed(1)}%`);
  }
}

function printReport() {
  console.log('='.repeat(60));
  console.log('测试结果汇总');
  console.log('='.repeat(60));
  console.log();
  console.log(`总计: ${testResults.total} 个断言`);
  console.log(`通过: ${testResults.passed} ✓`);
  console.log(`失败: ${testResults.failed} ✗`);
  console.log();
  
  if (testResults.failed > 0) {
    console.log('失败用例明细:');
    console.log('-'.repeat(60));
    testResults.failedCases.forEach((fc, idx) => {
      console.log(`${idx + 1}. ${fc.test}`);
      console.log(`   错误: ${fc.error}`);
      console.log();
    });
  }
  
  console.log('详细断言结果:');
  console.log('-'.repeat(60));
  testResults.assertions.forEach((a, idx) => {
    const status = a.status === 'PASS' ? '✓ PASS' : '✗ FAIL';
    console.log(`${String(idx + 1).padStart(2)}. [${status}] ${a.name}`);
    if (a.details) {
      console.log(`    ${a.details}`);
    }
  });
  
  console.log();
  console.log('='.repeat(60));
  
  if (testResults.failed === 0) {
    console.log('🎉 所有测试通过！');
  } else {
    console.log(`⚠️  有 ${testResults.failed} 个测试失败，请检查。`);
  }
  
  process.exit(testResults.failed > 0 ? 1 : 0);
}

runTests();
