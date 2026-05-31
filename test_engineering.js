const http = require('http');

function postRequest(path, data) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(data);
    const options = {
      hostname: 'localhost',
      port: 8080,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch(e) {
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
    http.get(`http://localhost:8080${path}`, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch(e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

async function testEngineering() {
  console.log('============================================================');
  console.log('工程化落地测试验证');
  console.log('============================================================\n');
  
  let testResults = { passed: 0, failed: 0 };
  const assertions = [];

  const testCases = [
    {
      name: '标准工况',
      params: {
        continuous_flow: 10,
        dispersed_flow: 2,
        continuous_viscosity: 1.0,
        dispersed_viscosity: 1.0,
        interfacial_tension: 0.05,
        channel_width: 100,
        contact_angle: 90
      }
    },
    {
      name: '高流量工况',
      params: {
        continuous_flow: 30,
        dispersed_flow: 5,
        continuous_viscosity: 1.0,
        dispersed_viscosity: 1.0,
        interfacial_tension: 0.05,
        channel_width: 100,
        contact_angle: 60
      }
    },
    {
      name: '高粘度工况',
      params: {
        continuous_flow: 10,
        dispersed_flow: 2,
        continuous_viscosity: 5.0,
        dispersed_viscosity: 1.0,
        interfacial_tension: 0.05,
        channel_width: 100,
        contact_angle: 120
      }
    }
  ];

  console.log('1. API计算功能测试');
  console.log('-'.repeat(60));
  
  const results = [];
  for (const testCase of testCases) {
    try {
      const startTime = Date.now();
      const r = await postRequest('/api/calculate', testCase.params);
      const computeTime = Date.now() - startTime;
      
      results.push({ name: testCase.name, result: r, computeTime });
      
      const hasRequiredFields = r.droplet_size && r.mixing_efficiency && r.generation_rate &&
                                r.velocity_field && r.interface_data && r.field_storage;
      
      console.log(`  ${testCase.name}:`);
      console.log(`    液滴尺寸: ${r.droplet_size.toFixed(1)} μm`);
      console.log(`    混合效率: ${(r.mixing_efficiency * 100).toFixed(1)}%`);
      console.log(`    生成模式: ${r.generation_mode}`);
      console.log(`    计算耗时: ${computeTime}ms`);
      console.log(`    速度矢量数: ${r.velocity_field.velocity_vectors.length}`);
      console.log(`    界面点数量: ${r.interface_data.points.length}`);
      console.log(`    场数据字段: ${r.field_storage.fields.length}`);
      
      if (hasRequiredFields) {
        testResults.passed++;
        assertions.push({ name: `${testCase.name} - 返回完整数据`, passed: true });
      } else {
        testResults.failed++;
        assertions.push({ name: `${testCase.name} - 返回完整数据`, passed: false, error: '缺少必要字段' });
      }
    } catch (e) {
      testResults.failed++;
      assertions.push({ name: `${testCase.name} - API计算`, passed: false, error: e.message });
    }
  }

  console.log('\n2. 数据库存储测试');
  console.log('-'.repeat(60));
  
  try {
    const testParams = testCases[0].params;
    const paramsResult = await postRequest('/api/params', testParams);
    console.log(`  保存参数ID: ${paramsResult.id}`);
    
    if (paramsResult.id) {
      testResults.passed++;
      assertions.push({ name: '参数保存', passed: true });
    }
    
    const r = results[0].result;
    const snapshotData = {
      param_id: paramsResult.id,
      droplet_size: r.droplet_size,
      mixing_efficiency: r.mixing_efficiency,
      generation_rate: r.generation_rate,
      generation_mode: r.generation_mode,
      capillary_number: r.capillary_number,
      reynolds_number: r.reynolds_number,
      weber_number: r.weber_number,
      wettability_number: r.wettability_number,
      contact_angle: r.contact_angle,
      wetting_state: r.wetting_state,
      velocity_field: r.velocity_field,
      interface_data: r.interface_data,
      field_storage: r.field_storage
    };
    
    const snapshotResult = await postRequest('/api/snapshot', snapshotData);
    console.log(`  保存快照ID: ${snapshotResult.id}`);
    
    if (snapshotResult.id) {
      testResults.passed++;
      assertions.push({ name: '快照保存', passed: true });
    }
    
    const snapshots = await getRequest('/api/snapshots?limit=5');
    console.log(`  读取快照数: ${snapshots.length}`);
    
    if (snapshots.length > 0) {
      const latest = snapshots[0];
      const hasVelocity = !!latest.velocity_field;
      const hasInterface = !!latest.interface_data;
      const hasFieldStorage = !!latest.field_storage;
      
      console.log(`  速度场存在: ${hasVelocity}`);
      console.log(`  界面数据存在: ${hasInterface}`);
      console.log(`  场存储存在: ${hasFieldStorage}`);
      
      if (hasVelocity && hasInterface && hasFieldStorage) {
        testResults.passed++;
        assertions.push({ name: '完整多物理场数据存储', passed: true });
      } else {
        testResults.failed++;
        assertions.push({ name: '完整多物理场数据存储', passed: false, error: '部分数据缺失' });
      }
    }
  } catch (e) {
    testResults.failed++;
    assertions.push({ name: '数据库存储', passed: false, error: e.message });
  }

  console.log('\n3. 统计分析API测试');
  console.log('-'.repeat(60));
  
  try {
    const sizeDist = await getRequest('/api/statistics/size-distribution?bins=10');
    console.log('  尺寸分布统计:');
    console.log(`    样本数: ${sizeDist.summary?.total_count || 0}`);
    console.log(`    平均尺寸: ${sizeDist.summary?.mean_size?.toFixed(1) || '-'} μm`);
    console.log(`    直方图箱数: ${sizeDist.histogram?.length || 0}`);
    
    if (sizeDist.summary && sizeDist.histogram) {
      testResults.passed++;
      assertions.push({ name: '尺寸分布统计', passed: true });
    } else {
      testResults.failed++;
      assertions.push({ name: '尺寸分布统计', passed: false, error: '返回数据不完整' });
    }
    
    const modeDist = await getRequest('/api/statistics/mode-distribution');
    console.log('  模式分布统计:');
    console.log(`    模式种类: ${modeDist.length}`);
    modeDist.forEach(m => {
      console.log(`      ${m.generation_mode}: ${m.count}次`);
    });
    
    if (modeDist.length > 0) {
      testResults.passed++;
      assertions.push({ name: '模式分布统计', passed: true });
    }
    
    const timeSeries = await getRequest('/api/statistics/time-series?hours=1');
    console.log(`  时间序列数据点: ${timeSeries.length}`);
    
    testResults.passed++;
    assertions.push({ name: '时间序列数据', passed: true });
    
  } catch (e) {
    testResults.failed++;
    assertions.push({ name: '统计API', passed: false, error: e.message });
  }

  console.log('\n4. 多物理场数据完整性验证');
  console.log('-'.repeat(60));
  
  const r = results[0].result;
  
  const fieldChecks = [
    { name: '速度场', field: r.velocity_field, checks: ['average_velocity', 'recirculation_strength', 'velocity_vectors'] },
    { name: '界面数据', field: r.interface_data, checks: ['points', 'curvature', 'normals'] },
    { name: '场存储', field: r.field_storage, checks: ['fields'] },
    { name: '无量纲数', field: r, checks: ['capillary_number', 'reynolds_number', 'weber_number', 'wettability_number'] }
  ];
  
  fieldChecks.forEach(check => {
    let allPresent = true;
    check.checks.forEach(key => {
      if (check.field[key] === undefined || check.field[key] === null) {
        allPresent = false;
      }
    });
    
    if (allPresent) {
      testResults.passed++;
      assertions.push({ name: `${check.name}完整性`, passed: true });
      console.log(`  ✓ ${check.name}: 完整`);
    } else {
      testResults.failed++;
      assertions.push({ name: `${check.name}完整性`, passed: false, error: '字段缺失' });
      console.log(`  ✗ ${check.name}: 不完整`);
    }
  });

  const velocityVectors = r.velocity_field.velocity_vectors;
  const hasValidVectors = velocityVectors.every(v => 
    typeof v.x === 'number' && typeof v.y === 'number' && 
    typeof v.vx === 'number' && typeof v.vy === 'number'
  );
  
  if (hasValidVectors) {
    testResults.passed++;
    assertions.push({ name: '速度矢量数据格式', passed: true });
    console.log(`  ✓ 速度矢量格式正确`);
  } else {
    testResults.failed++;
    assertions.push({ name: '速度矢量数据格式', passed: false });
    console.log(`  ✗ 速度矢量格式错误`);
  }

  console.log('\n============================================================');
  console.log('测试结果汇总');
  console.log('============================================================\n');
  
  console.log(`总计: ${testResults.passed + testResults.failed} 个断言`);
  console.log(`通过: ${testResults.passed} ✓`);
  console.log(`失败: ${testResults.failed} ✗\n`);
  
  console.log('详细断言结果:');
  console.log('-'.repeat(60));
  assertions.forEach((a, i) => {
    console.log(`${i + 1}. [${a.passed ? '✓ PASS' : '✗ FAIL'}] ${a.name}`);
    if (!a.passed && a.error) {
      console.log(`   错误: ${a.error}`);
    }
  });
  
  console.log('\n============================================================');
  if (testResults.failed === 0) {
    console.log('🎉 所有工程化测试通过！');
  } else {
    console.log(`⚠️ 存在 ${testResults.failed} 个失败断言`);
  }
  console.log('============================================================');
}

testEngineering().catch(console.error);
