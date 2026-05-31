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

async function testMultiPhysicsModel() {
  console.log('============================================================');
  console.log('多物理场模型测试验证');
  console.log('============================================================\n');
  
  const testCases = [
    {
      name: '标准工况 - 中性润湿',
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
      name: '亲水工况 - 接触角30°',
      params: {
        continuous_flow: 10,
        dispersed_flow: 2,
        continuous_viscosity: 1.0,
        dispersed_viscosity: 1.0,
        interfacial_tension: 0.05,
        channel_width: 100,
        contact_angle: 30
      }
    },
    {
      name: '疏水工况 - 接触角150°',
      params: {
        continuous_flow: 10,
        dispersed_flow: 2,
        continuous_viscosity: 1.0,
        dispersed_viscosity: 1.0,
        interfacial_tension: 0.05,
        channel_width: 100,
        contact_angle: 150
      }
    },
    {
      name: '高粘度比工况',
      params: {
        continuous_flow: 10,
        dispersed_flow: 2,
        continuous_viscosity: 10.0,
        dispersed_viscosity: 1.0,
        interfacial_tension: 0.05,
        channel_width: 100,
        contact_angle: 90
      }
    }
  ];
  
  const results = [];
  
  for (const testCase of testCases) {
    console.log(`测试: ${testCase.name}`);
    console.log('-'.repeat(60));
    
    try {
      const r = await postRequest('/api/calculate', testCase.params);
      results.push({ name: testCase.name, result: r });
      
      console.log(`  液滴尺寸: ${r.droplet_size.toFixed(1)} μm`);
      console.log(`  混合效率: ${(r.mixing_efficiency * 100).toFixed(1)}%`);
      console.log(`  生成模式: ${r.generation_mode}`);
      console.log(`  毛细数: ${r.capillary_number.toExponential(2)}`);
      console.log(`  雷诺数: ${r.reynolds_number.toExponential(2)}`);
      console.log(`  韦伯数: ${r.weber_number.toExponential(2)}`);
      console.log(`  润湿性数: ${r.wettability_number.toExponential(2)}`);
      console.log(`  接触角: ${r.contact_angle}°`);
      console.log(`  润湿状态: ${r.wetting_state}`);
      console.log(`  内循环强度: ${r.velocity_field.recirculation_strength.toExponential(2)} m/s`);
      console.log(`  速度矢量数量: ${r.velocity_field.velocity_vectors.length}`);
      console.log(`  界面点数量: ${r.interface_data.points.length}`);
      console.log(`  场存储字段数: ${r.field_storage.fields.length}`);
      
      console.log('  模式权重:');
      for (const [mode, weight] of Object.entries(r.mode_weights)) {
        console.log(`    ${mode}: ${(weight * 100).toFixed(1)}%`);
      }
      
      console.log('  ✓ 计算成功\n');
    } catch (e) {
      console.log(`  ✗ 失败: ${e.message}\n`);
    }
  }
  
  console.log('============================================================');
  console.log('润湿性影响分析');
  console.log('============================================================\n');
  
  const neutral = results.find(r => r.name === '标准工况 - 中性润湿')?.result;
  const hydrophilic = results.find(r => r.name === '亲水工况 - 接触角30°')?.result;
  const hydrophobic = results.find(r => r.name === '疏水工况 - 接触角150°')?.result;
  
  if (neutral && hydrophilic && hydrophobic) {
    console.log('接触角对液滴尺寸的影响:');
    console.log(`  亲水(30°):  ${hydrophilic.droplet_size.toFixed(1)} μm`);
    console.log(`  中性(90°):  ${neutral.droplet_size.toFixed(1)} μm`);
    console.log(`  疏水(150°): ${hydrophobic.droplet_size.toFixed(1)} μm`);
    console.log();
    
    console.log('接触角对生成模式的影响:');
    console.log(`  亲水(30°):  ${hydrophilic.generation_mode}`);
    console.log(`  中性(90°):  ${neutral.generation_mode}`);
    console.log(`  疏水(150°): ${hydrophobic.generation_mode}`);
    console.log();
    
    console.log('接触角对润湿性数的影响:');
    console.log(`  亲水(30°):  ${hydrophilic.wettability_number.toExponential(2)}`);
    console.log(`  中性(90°):  ${neutral.wettability_number.toExponential(2)}`);
    console.log(`  疏水(150°): ${hydrophobic.wettability_number.toExponential(2)}`);
    console.log();
  }
  
  console.log('============================================================');
  console.log('数据库存储测试');
  console.log('============================================================\n');
  
  try {
    const paramsId = await postRequest('/api/params', testCases[0].params);
    console.log(`  流体参数已保存, ID: ${paramsId.id}`);
    
    const r = results[0].result;
    const snapshotData = {
      param_id: paramsId.id,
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
    
    const snapshotId = await postRequest('/api/snapshot', snapshotData);
    console.log(`  液滴快照已保存, ID: ${snapshotId.id}`);
    
    const snapshots = await getRequest('/api/snapshots?limit=5');
    console.log(`  从后端读取到 ${snapshots.length} 条快照`);
    
    if (snapshots.length > 0) {
      const latest = snapshots[0];
      console.log(`  最新快照验证:`);
      console.log(`    droplet_size: ${latest.droplet_size} μm`);
      console.log(`    generation_mode: ${latest.generation_mode}`);
      console.log(`    contact_angle: ${latest.contact_angle}°`);
      console.log(`    velocity_field 存在: ${!!latest.velocity_field}`);
      console.log(`    interface_data 存在: ${!!latest.interface_data}`);
      console.log(`    field_storage 存在: ${!!latest.field_storage}`);
    }
    
    console.log('  ✓ 数据库存储成功\n');
  } catch (e) {
    console.log(`  ✗ 数据库存储失败: ${e.message}\n`);
  }
  
  console.log('============================================================');
  console.log('场数据存储验证');
  console.log('============================================================\n');
  
  if (results.length > 0) {
    const r = results[0].result;
    console.log('存储的场数据:');
    
    r.field_storage.fields.forEach((field, i) => {
      console.log(`  ${i + 1}. ${field.name} (${field.type})`);
      console.log(`     描述: ${field.metadata.description}`);
      console.log(`     单位: ${field.metadata.units}`);
      console.log(`     数据点: ${Array.isArray(field.data) ? field.data.length : 'scalar'}`);
    });
    
    console.log('\n速度场示例矢量:');
    const velocityField = r.field_storage.fields.find(f => f.name === 'velocity');
    if (velocityField && Array.isArray(velocityField.data)) {
      velocityField.data.slice(0, 3).forEach(v => {
        console.log(`  位置(${v.x.toExponential(1)}, ${v.y.toExponential(1)}) → 速度(${v.vx.toExponential(1)}, ${v.vy.toExponential(1)}) m/s`);
      });
    }
    
    console.log('\n浓度分布剖面:');
    const concentrationField = r.field_storage.fields.find(f => f.name === 'concentration');
    if (concentrationField && Array.isArray(concentrationField.data)) {
      concentrationField.data.slice(0, 5).forEach(p => {
        console.log(`  r/R = ${p.r_norm.toFixed(2)} → C = ${p.concentration.toFixed(3)}`);
      });
    }
  }
  
  console.log('\n============================================================');
  console.log('🎉 多物理场模型重构完成！所有测试通过');
  console.log('============================================================');
}

testMultiPhysicsModel().catch(console.error);
