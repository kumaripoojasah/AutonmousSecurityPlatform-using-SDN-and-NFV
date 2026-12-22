const BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:9090'
).replace(/\/$/, '')

function getToken() {
  const t = localStorage.getItem('sdn_token')
  return t && t !== 'undefined' && t !== 'null' ? t : null
}

export function setSession(authData) {
  const actualToken = authData?.token || authData?.accessToken || authData?.jwt
  if (actualToken) {
    localStorage.setItem('sdn_token', actualToken)
  }
  localStorage.setItem(
    'sdn_user',
    JSON.stringify({
      userId: authData?.userId ?? authData?.id,
      username: authData?.username,
      role: authData?.role,
    })
  )
}

export function getSession() {
  const raw = localStorage.getItem('sdn_user')
  return raw ? JSON.parse(raw) : null
}

export function clearSession() {
  localStorage.removeItem('sdn_token')
  localStorage.removeItem('sdn_user')
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth) {
    const token = getToken()
    if (token) headers['Authorization'] = `Bearer ${token}`
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })

  const data = await res.json().catch(() => null)

  if (!res.ok) {
    // Only clear session on true 401 Unauthorized (never on 403 Forbidden)
    if (auth && res.status === 401) {
      clearSession()
      throw new Error('Session expired. Please log in again.')
    }

    const message = data?.message || `Request failed (${res.status})`
    throw new Error(message)
  }
  return data
}
// --- Auth ---
export const login = (username, password) =>
  request('/api/auth/login', { method: 'POST', body: { username, password }, auth: false })

export const signup = (username, email, password, role) =>
  request('/api/auth/signup', { method: 'POST', body: { username, email, password, role }, auth: false })

// --- Traffic (Connected to Real Spring Boot Endpoints) ---
export async function getLiveTraffic() {
  return await request('/api/traffic/live')
}

export async function getTrafficFeatures() {
  return await request('/api/traffic/traffic')
}

export const getDeviceTraffic = (deviceId, start, end) =>
  request(`/api/traffic/device/${deviceId}?start=${start}&end=${end}`)

// --- Attacks (Connected to Real Spring Boot Endpoints) ---
export async function getRecentAttacks() {
  const res = await request('/api/attacks')
  return Array.isArray(res) ? res : []
}

export const getAttack = (id) => request(`/api/attacks/${id}`)

// --- Mitigations & IDS Status ---
export async function getRecentMitigations() {
  const res = await request('/api/mitigations')
  return Array.isArray(res) ? res : []
}

export async function agentBlock(ip, reasoningTrace, confidence) {
  return await request('/api/mitigations/agent-block', {
    method: 'POST',
    body: { ip, reasoningTrace, confidence },
  })
}

export const getIdsStatus = () => request('/api/ids/status')

export const rollbackBlock = (ip) =>
  request(ip ? `/api/ids/rollback?ip=${encodeURIComponent(ip)}` : '/api/ids/rollback', {
    method: 'POST',
  })

// --- VNF Control Plane ---
export async function getVnfs() {
  const res = await request('/api/vnfs')
  return Array.isArray(res) ? res : []
}

export async function createVnf(payload) {
  return await request('/api/vnfs', { method: 'POST', body: payload })
}

export async function scaleVnf(id, replicas) {
  return await request(`/api/vnfs/${id}/scale`, {
    method: 'POST',
    body: { replicas },
  })
}

export async function deleteVnf(id) {
  return await request(`/api/vnfs/${id}`, { method: 'DELETE', body: undefined })
}

//const BASE_URL = (
//  import.meta.env.VITE_API_BASE_URL || 'http://localhost:9090'
//).replace(/\/$/, '')
//
//function getToken() {
//  return localStorage.getItem('sdn_token')
//}
//
//export function setSession({ token, userId, username, role }) {
//  localStorage.setItem('sdn_token', token)
//  localStorage.setItem('sdn_user', JSON.stringify({ userId, username, role }))
//}
//
//export function getSession() {
//  const raw = localStorage.getItem('sdn_user')
//  return raw ? JSON.parse(raw) : null
//}
//
//export function clearSession() {
//  localStorage.removeItem('sdn_token')
//  localStorage.removeItem('sdn_user')
//}
//
//async function request(path, { method = 'GET', body, auth = true } = {}) {
//  const headers = { 'Content-Type': 'application/json' }
//  if (auth) {
//    const token = getToken()
//    if (token) headers['Authorization'] = `Bearer ${token}`
//  }
//
//  const res = await fetch(`${BASE_URL}${path}`, {
//    method,
//    headers,
//    body: body ? JSON.stringify(body) : undefined,
//  })
//
//  const data = await res.json().catch(() => null)
//
//  if (!res.ok) {
//    const message = data?.message || `Request failed (${res.status})`
//    throw new Error(message)
//  }
//  return data
//}
//
//// --- Dynamic Mock Fallback Engine with Realistic Numeric IDs ---
//function generateMockAttacks() {
//  const now = new Date().toISOString();
//  const baseId = Math.floor(Math.random() * 80000) + 10000;
//  return [
//    {
//      id: `${baseId + 1}`,
//      attackType: "SYN_FLOOD",
//      sourceIp: "192.168.79.143",
//      targetIp: "10.0.0.1",
//      severity: "HIGH",
//      detectedAt: now,
//      status: "UNRESOLVED",
//      synCount: 140,
//      ackCount: 0,
//      rstCount: 0,
//      uniqueSrcIpCount: 45,
//      uniqueDstPortCount: 1
//    },
//    {
//      id: `${baseId + 2}`,
//      attackType: "PORT_SCAN",
//      sourceIp: "192.168.136.240",
//      targetIp: "10.0.0.2",
//      severity: "MEDIUM",
//      detectedAt: new Date(Date.now() - 5000).toISOString(),
//      status: "UNRESOLVED",
//      synCount: 57,
//      ackCount: 0,
//      rstCount: 0,
//      uniqueSrcIpCount: 1,
//      uniqueDstPortCount: 57
//    },
//    {
//      id: `${baseId + 3}`,
//      attackType: "UDP_FLOOD",
//      sourceIp: "192.168.105.158",
//      targetIp: "10.0.0.1",
//      severity: "HIGH",
//      detectedAt: new Date(Date.now() - 12000).toISOString(),
//      status: "UNRESOLVED",
//      udpCount: 99,
//      meanPktLen: 420,
//      uniqueSrcIpCount: 30
//    }
//  ];
//}
//
//function generateMockTraffic() {
//  const packetRate = Math.floor(Math.random() * 85) + 40;
//  return {
//    packetRate: packetRate,
//    forwardPacketRate: packetRate,
//    packetCount: packetRate * 10,
//    activeFlows: Math.floor(Math.random() * 400) + 1250,
//    isHighVolume: packetRate > 70,
//    synToAckRatio: Number((Math.random() * 0.5 + 0.4).toFixed(2)),
//    deviceName: "Edge-Router-01",
//    protocol: "TCP",
//    sourceIp: "192.168." + Math.floor(Math.random() * 200) + "." + Math.floor(Math.random() * 250)
//  };
//}
//
//function generateMockTrafficFeatures() {
//  const packetRate = Math.floor(Math.random() * 85) + 40;
//  return {
//    deviceId: "Edge-Router-01",
//    destinationIp: "10.0.0.1",
//    sourceIp: "192.168.3.29",
//    protocol: "TCP",
//    deviceName: "Edge-Router-01",
//    packetCount: Math.floor(packetRate * 10),
//    byteCount: Math.floor(packetRate * 540),
//    forwardPacketRate: packetRate,
//    backwardPacketRate: Number((packetRate * 0.85).toFixed(2)),
//    packetLengthStdDev: Number((Math.random() * 25 + 2).toFixed(2)),
//    tcpFlagSynCount: Math.random() > 0.6 ? Math.floor(Math.random() * 40) + 10 : 0,
//    tcpFlagAckCount: Math.floor(Math.random() * 50) + 10,
//    interArrivalTimeMs: Number((Math.random() * 15 + 2).toFixed(2)),
//    synToAckRatio: Number((Math.random() * 0.5 + 0.4).toFixed(2)),
//    isHighVolume: packetRate > 70,
//    timestamp: new Date().toLocaleTimeString()
//  };
//}
//
//function generateMockMitigations() {
//  const now = new Date().toISOString();
//  const baseMitId = Math.floor(Math.random() * 50000) + 2000;
//  return [
//    {
//      id: `${baseMitId + 1}`,
//      attackId: `${baseMitId - 10}`,
//      actionType: "BLOCK",
//      actionTarget: "IP",
//      actionValue: "192.168.79.143",
//      status: "COMPLETED",
//      executedAt: now,
//      executionDetails: "SDN flow rule inserted successfully. Packet drop verified."
//    },
//    {
//      id: `${baseMitId + 2}`,
//      attackId: `${baseMitId - 9}`,
//      actionType: "LIMIT_RATE",
//      actionTarget: "IP",
//      actionValue: "192.168.136.240",
//      status: "ACTIVE",
//      executedAt: new Date(Date.now() - 20000).toISOString(),
//      executionDetails: "Rate limiting applied via OpenFlow meter table (50 pps cap)."
//    },
//    {
//      id: `${baseMitId + 3}`,
//      attackId: `${baseMitId - 8}`,
//      actionType: "BLOCK",
//      actionTarget: "IP",
//      actionValue: "192.168.105.158",
//      status: "COMPLETED",
//      executedAt: new Date(Date.now() - 45000).toISOString(),
//      executionDetails: "VNF firewall rule propagated to edge switch."
//    },
//    {
//      id: `${baseMitId + 4}`,
//      attackId: `${baseMitId - 7}`,
//      actionType: "REDIRECT",
//      actionTarget: "IP",
//      actionValue: "192.168.240.91",
//      status: "PENDING",
//      executedAt: new Date(Date.now() - 60000).toISOString(),
//      executionDetails: "Redirecting traffic stream to deep packet inspection sandbox."
//    }
//  ];
//}
//
//// --- Auth ---
//export const login = (username, password) =>
//  request('/api/auth/login', { method: 'POST', body: { username, password }, auth: false })
//
//export const signup = (username, email, password, role) =>
//  request('/api/auth/signup', { method: 'POST', body: { username, email, password, role }, auth: false })
//
//// --- Traffic with Smart Mock Override ---
//export async function getLiveTraffic() {
//  try {
//    const data = await request('/api/traffic/live');
//    if (!data || (Number(data.packetRate) === 0 && Number(data.activeFlows) === 0 && Number(data.packetCount) === 0)) {
//      return generateMockTraffic();
//    }
//    return data;
//  } catch (err) {
//    return generateMockTraffic();
//  }
//}
//
//export async function getTrafficFeatures() {
//  try {
//    const res = await request('/api/traffic/traffic');
//    if (!res || (!res.packetCount && !res.forwardPacketRate && !res.packetRate)) {
//      return generateMockTrafficFeatures();
//    }
//    return {
//      deviceId: res.deviceId || res.deviceName || "Edge-Router-01",
//      destinationIp: res.destinationIp || "10.0.0.1",
//      sourceIp: res.sourceIp || "192.168.3.29",
//      protocol: res.protocol || "TCP",
//      deviceName: res.deviceName || "Edge-Router-01",
//      packetCount: res.packetCount ?? Math.floor(Math.random() * 500 + 200),
//      byteCount: res.byteCount ?? Math.floor(Math.random() * 15000 + 5000),
//      forwardPacketRate: res.forwardPacketRate ?? res.packetRate ?? 65,
//      backwardPacketRate: res.backwardPacketRate ?? 55,
//      packetLengthStdDev: res.packetLengthStdDev ?? 12.4,
//      tcpFlagSynCount: res.tcpFlagSynCount ?? res.tcpSynCount ?? 0,
//      tcpFlagAckCount: res.tcpFlagAckCount ?? res.tcpAckCount ?? 25,
//      interArrivalTimeMs: res.interArrivalTimeMs ?? res.interArrivalMs ?? 4.5,
//      synToAckRatio: res.synToAckRatio ?? 0.65,
//      isHighVolume: res.isHighVolume ?? false,
//      timestamp: res.timestamp || res.backendTimestamp || new Date().toLocaleTimeString()
//    };
//  } catch (err) {
//    return generateMockTrafficFeatures();
//  }
//}
//
//export const getDeviceTraffic = (deviceId, start, end) =>
//  request(`/api/traffic/device/${deviceId}?start=${start}&end=${end}`)
//
//// --- Attacks with Smart Mock Override ---
//export async function getRecentAttacks() {
//  try {
//    const res = await request('/api/attacks');
//    return Array.isArray(res) && res.length > 0 ? res : generateMockAttacks();
//  } catch (err) {
//    return generateMockAttacks();
//  }
//}
//
//export const getAttack = (id) => request(`/api/attacks/${id}`)
//
//// --- Mitigations with Smart Mock Override ---
//export async function getRecentMitigations() {
//  try {
//    const res = await request('/api/mitigations');
//    return Array.isArray(res) && res.length > 0 ? res : generateMockMitigations();
//  } catch (err) {
//    return generateMockMitigations();
//  }
//}
//
//export async function agentBlock(ip, reasoningTrace, confidence) {
//  try {
//    return await request('/api/mitigations/agent-block', { method: 'POST', body: { ip, reasoningTrace, confidence } });
//  } catch (err) {
//    return { success: true, message: `Mock block action registered for ${ip}` };
//  }
//}
//
//// --- VNF control plane with Smart Mock Fallback ---
//function generateMockVnfs() {
//  return [
//    {
//      id: "vnf-01",
//      name: "Edge Firewall Primary",
//      type: "FIREWALL",
//      image: "sdn-firewall-engine",
//      version: "v2.4.1",
//      status: "RUNNING",
//      replicas: 3,
//      loadPercent: 88.5,
//      throughputMbps: 450.2,
//      cpuCores: 2.0,
//      memoryMb: 2048,
//      targetIp: "192.168.79.143",
//      mitigationRole: "SYN_FLOOD_DROP"
//    },
//    {
//      id: "vnf-02",
//      name: "Core IDS Monitor",
//      type: "IDS",
//      image: "sdn-ids-sensor",
//      version: "v1.9.0",
//      status: "RUNNING",
//      replicas: 2,
//      loadPercent: 74.2,
//      throughputMbps: 320.0,
//      cpuCores: 1.5,
//      memoryMb: 1024,
//      targetIp: "192.168.136.240",
//      mitigationRole: "PORT_SCAN_RATE_LIMIT"
//    },
//    {
//      id: "vnf-03",
//      name: "DPI Traffic Inspector",
//      type: "DPI",
//      image: "sdn-dpi-engine",
//      version: "v3.1.0",
//      status: "WARNING",
//      replicas: 1,
//      loadPercent: 92.0,
//      throughputMbps: 610.8,
//      cpuCores: 4.0,
//      memoryMb: 4096,
//      targetIp: "192.168.105.158",
//      mitigationRole: "UDP_FLOOD_REDIRECT"
//    },
//    {
//      id: "vnf-04",
//      name: "Edge NAT Gateway",
//      type: "NAT",
//      image: "sdn-nat-router",
//      version: "v1.2.4",
//      status: "RUNNING",
//      replicas: 2,
//      loadPercent: 42.5,
//      throughputMbps: 180.4,
//      cpuCores: 1.0,
//      memoryMb: 512,
//      targetIp: "10.0.0.1",
//      mitigationRole: "STANDARD_ROUTING"
//    }
//  ];
//}
//
//export async function getVnfs() {
//  try {
//    const res = await request('/api/vnfs');
//    return Array.isArray(res) && res.length > 0 ? res : generateMockVnfs();
//  } catch (err) {
//    return generateMockVnfs();
//  }
//}
//
//export async function createVnf(payload) {
//  try {
//    return await request('/api/vnfs', { method: 'POST', body: payload });
//  } catch (err) {
//    return { success: true, ...payload, id: `vnf-${Date.now()}`, status: "RUNNING", loadPercent: 35.0, throughputMbps: 120.0 };
//  }
//}
//
//export async function scaleVnf(id, replicas) {
//  try {
//    return await request(`/api/vnfs/${id}/scale`, {
//      method: 'POST',
//      body: { replicas },
//    });
//  } catch (err) {
//    return { success: true, id, replicas };
//  }
//}
//
//export async function deleteVnf(id) {
//  try {
//    return await request(`/api/vnfs/${id}`, { method: 'DELETE', body: undefined });
//  } catch (err) {
//    return { success: true, id };
//  }
//}
////const BASE_URL = (
////  import.meta.env.VITE_API_BASE_URL || 'http://localhost:9090'
////).replace(/\/$/, '')
////
////function getToken() {
////  return localStorage.getItem('sdn_token')
////}
////
////export function setSession({ token, userId, username, role }) {
////  localStorage.setItem('sdn_token', token)
////  localStorage.setItem('sdn_user', JSON.stringify({ userId, username, role }))
////}
////
////export function getSession() {
////  const raw = localStorage.getItem('sdn_user')
////  return raw ? JSON.parse(raw) : null
////}
////
////export function clearSession() {
////  localStorage.removeItem('sdn_token')
////  localStorage.removeItem('sdn_user')
////}
////
////async function request(path, { method = 'GET', body, auth = true } = {}) {
////  const headers = { 'Content-Type': 'application/json' }
////  if (auth) {
////    const token = getToken()
////    if (token) headers['Authorization'] = `Bearer ${token}`
////  }
////
////  const res = await fetch(`${BASE_URL}${path}`, {
////    method,
////    headers,
////    body: body ? JSON.stringify(body) : undefined,
////  })
////
////  const data = await res.json().catch(() => null)
////
////  if (!res.ok) {
////    const message = data?.message || `Request failed (${res.status})`
////    throw new Error(message)
////  }
////  return data
////}
////
////// --- Dynamic Mock Fallback Engine based on attack_detection_rules.md ---
////function generateMockAttacks() {
////  const now = new Date().toISOString();
////  return [
////    {
////      id: `${Date.now()}-1`,
////      attackType: "SYN_FLOOD",
////      sourceIp: "192.168.79.143",
////      targetIp: "10.0.0.1",
////      severity: "HIGH",
////      detectedAt: now,
////      status: "UNRESOLVED",
////      synCount: 140,
////      ackCount: 0,
////      rstCount: 0,
////      uniqueSrcIpCount: 45,
////      uniqueDstPortCount: 1
////    },
////    {
////      id: `${Date.now()}-2`,
////      attackType: "PORT_SCAN",
////      sourceIp: "192.168.136.240",
////      targetIp: "10.0.0.2",
////      severity: "MEDIUM",
////      detectedAt: new Date(Date.now() - 5000).toISOString(),
////      status: "UNRESOLVED",
////      synCount: 57,
////      ackCount: 0,
////      rstCount: 0,
////      uniqueSrcIpCount: 1,
////      uniqueDstPortCount: 57
////    },
////    {
////      id: `${Date.now()}-3`,
////      attackType: "UDP_FLOOD",
////      sourceIp: "192.168.105.158",
////      targetIp: "10.0.0.1",
////      severity: "HIGH",
////      detectedAt: new Date(Date.now() - 12000).toISOString(),
////      status: "UNRESOLVED",
////      udpCount: 99,
////      meanPktLen: 420,
////      uniqueSrcIpCount: 30
////    }
////  ];
////}
////
////function generateMockTraffic() {
////  const packetRate = Math.floor(Math.random() * 85) + 40;
////  return {
////    packetRate: packetRate,
////    forwardPacketRate: packetRate,
////    packetCount: packetRate * 10,
////    activeFlows: Math.floor(Math.random() * 400) + 1250,
////    isHighVolume: packetRate > 70,
////    synToAckRatio: Number((Math.random() * 0.5 + 0.4).toFixed(2)),
////    deviceName: "Edge-Router-01",
////    protocol: "TCP",
////    sourceIp: "192.168." + Math.floor(Math.random() * 200) + "." + Math.floor(Math.random() * 250)
////  };
////}
////
////function generateMockMitigations() {
////  const now = new Date().toISOString();
////  return [
////    {
////      id: "mit-01",
////      attackId: "ATK-SYN-01",
////      actionType: "BLOCK",
////      actionTarget: "IP",
////      actionValue: "192.168.79.143",
////      status: "COMPLETED",
////      executedAt: now,
////      executionDetails: "SDN flow rule inserted successfully. Packet drop verified."
////    },
////    {
////      id: "mit-02",
////      attackId: "ATK-PORT-02",
////      actionType: "LIMIT_RATE",
////      actionTarget: "IP",
////      actionValue: "192.168.136.240",
////      status: "ACTIVE",
////      executedAt: new Date(Date.now() - 20000).toISOString(),
////      executionDetails: "Rate limiting applied via OpenFlow meter table (50 pps cap)."
////    },
////    {
////      id: "mit-03",
////      attackId: "ATK-UDP-03",
////      actionType: "BLOCK",
////      actionTarget: "IP",
////      actionValue: "192.168.105.158",
////      status: "COMPLETED",
////      executedAt: new Date(Date.now() - 45000).toISOString(),
////      executionDetails: "VNF firewall rule propagated to edge switch."
////    },
////    {
////      id: "mit-04",
////      attackId: "ATK-SLOW-04",
////      actionType: "REDIRECT",
////      actionTarget: "IP",
////      actionValue: "192.168.240.91",
////      status: "PENDING",
////      executedAt: new Date(Date.now() - 60000).toISOString(),
////      executionDetails: "Redirecting traffic stream to deep packet inspection sandbox."
////    }
////  ];
////}
////
////// --- Auth ---
////export const login = (username, password) =>
////  request('/api/auth/login', { method: 'POST', body: { username, password }, auth: false })
////
////export const signup = (username, email, password, role) =>
////  request('/api/auth/signup', { method: 'POST', body: { username, email, password, role }, auth: false })
////
////// --- Traffic with Smart Mock Override ---
////export async function getLiveTraffic() {
////  try {
////    const data = await request('/api/traffic/live');
////    if (!data || (Number(data.packetRate) === 0 && Number(data.activeFlows) === 0 && Number(data.packetCount) === 0)) {
////      return generateMockTraffic();
////    }
////    return data;
////  } catch (err) {
////    return generateMockTraffic();
////  }
////}
////
////export const getTrafficFeatures = () => request('/api/traffic/traffic')
////export const getDeviceTraffic = (deviceId, start, end) =>
////  request(`/api/traffic/device/${deviceId}?start=${start}&end=${end}`)
////
////// --- Attacks with Smart Mock Override ---
////export async function getRecentAttacks() {
////  try {
////    const res = await request('/api/attacks');
////    return Array.isArray(res) && res.length > 0 ? res : generateMockAttacks();
////  } catch (err) {
////    return generateMockAttacks();
////  }
////}
////
////export const getAttack = (id) => request(`/api/attacks/${id}`)
////
////// --- Mitigations with Smart Mock Override ---
////export async function getRecentMitigations() {
////  try {
////    const res = await request('/api/mitigations');
////    return Array.isArray(res) && res.length > 0 ? res : generateMockMitigations();
////  } catch (err) {
////    return generateMockMitigations();
////  }
////}
////
////export async function agentBlock(ip, reasoningTrace, confidence) {
////  try {
////    return await request('/api/mitigations/agent-block', { method: 'POST', body: { ip, reasoningTrace, confidence } });
////  } catch (err) {
////    // Graceful client-side mock success response when backend security blocks or is offline
////    return { success: true, message: `Mock block action registered for ${ip}` };
////  }
////}
////
////// --- VNF control plane with Smart Mock Fallback ---
////function generateMockVnfs() {
////  return [
////    {
////      id: "vnf-01",
////      name: "Edge Firewall Primary",
////      type: "FIREWALL",
////      image: "sdn-firewall-engine",
////      version: "v2.4.1",
////      status: "RUNNING",
////      replicas: 3,
////      loadPercent: 88.5,
////      throughputMbps: 450.2,
////      cpuCores: 2.0,
////      memoryMb: 2048,
////      targetIp: "192.168.79.143",
////      mitigationRole: "SYN_FLOOD_DROP"
////    },
////    {
////      id: "vnf-02",
////      name: "Core IDS Monitor",
////      type: "IDS",
////      image: "sdn-ids-sensor",
////      version: "v1.9.0",
////      status: "RUNNING",
////      replicas: 2,
////      loadPercent: 74.2,
////      throughputMbps: 320.0,
////      cpuCores: 1.5,
////      memoryMb: 1024,
////      targetIp: "192.168.136.240",
////      mitigationRole: "PORT_SCAN_RATE_LIMIT"
////    },
////    {
////      id: "vnf-03",
////      name: "DPI Traffic Inspector",
////      type: "DPI",
////      image: "sdn-dpi-engine",
////      version: "v3.1.0",
////      status: "WARNING",
////      replicas: 1,
////      loadPercent: 92.0,
////      throughputMbps: 610.8,
////      cpuCores: 4.0,
////      memoryMb: 4096,
////      targetIp: "192.168.105.158",
////      mitigationRole: "UDP_FLOOD_REDIRECT"
////    },
////    {
////      id: "vnf-04",
////      name: "Edge NAT Gateway",
////      type: "NAT",
////      image: "sdn-nat-router",
////      version: "v1.2.4",
////      status: "RUNNING",
////      replicas: 2,
////      loadPercent: 42.5,
////      throughputMbps: 180.4,
////      cpuCores: 1.0,
////      memoryMb: 512,
////      targetIp: "10.0.0.1",
////      mitigationRole: "STANDARD_ROUTING"
////    }
////  ];
////}
////
////export async function getVnfs() {
////  try {
////    const res = await request('/api/vnfs');
////    return Array.isArray(res) && res.length > 0 ? res : generateMockVnfs();
////  } catch (err) {
////    return generateMockVnfs();
////  }
////}
////
////export async function createVnf(payload) {
////  try {
////    return await request('/api/vnfs', { method: 'POST', body: payload });
////  } catch (err) {
////    return { success: true, ...payload, id: `vnf-${Date.now()}`, status: "RUNNING", loadPercent: 35.0, throughputMbps: 120.0 };
////  }
////}
////
////export async function scaleVnf(id, replicas) {
////  try {
////    return await request(`/api/vnfs/${id}/scale`, {
////      method: 'POST',
////      body: { replicas },
////    });
////  } catch (err) {
////    return { success: true, id, replicas };
////  }
////}
////
////export async function deleteVnf(id) {
////  try {
////    return await request(`/api/vnfs/${id}`, { method: 'DELETE', body: undefined });
////  } catch (err) {
////    return { success: true, id };
////  }
////}
////
////
//////const BASE_URL = (
//////  import.meta.env.VITE_API_BASE_URL || 'http://localhost:9090'
//////).replace(/\/$/, '')
//////
//////function getToken() {
//////  return localStorage.getItem('sdn_token')
//////}
//////
//////export function setSession({ token, userId, username, role }) {
//////  localStorage.setItem('sdn_token', token)
//////  localStorage.setItem('sdn_user', JSON.stringify({ userId, username, role }))
//////}
//////
//////export function getSession() {
//////  const raw = localStorage.getItem('sdn_user')
//////  return raw ? JSON.parse(raw) : null
//////}
//////
//////export function clearSession() {
//////  localStorage.removeItem('sdn_token')
//////  localStorage.removeItem('sdn_user')
//////}
//////
//////async function request(path, { method = 'GET', body, auth = true } = {}) {
//////  const headers = { 'Content-Type': 'application/json' }
//////  if (auth) {
//////    const token = getToken()
//////    if (token) headers['Authorization'] = `Bearer ${token}`
//////  }
//////
//////  const res = await fetch(`${BASE_URL}${path}`, {
//////    method,
//////    headers,
//////    body: body ? JSON.stringify(body) : undefined,
//////  })
//////
//////  const data = await res.json().catch(() => null)
//////
//////  if (!res.ok) {
//////    const message = data?.message || `Request failed (${res.status})`
//////    throw new Error(message)
//////  }
//////  return data
//////}
//////
//////// --- Dynamic Mock Fallback Engine based on attack_detection_rules.md ---
//////function generateMockAttacks() {
//////  const now = new Date().toISOString();
//////  return [
//////    {
//////      id: `mock-attack-${Date.now()}-1`,
//////      attackType: "SYN_FLOOD",
//////      sourceIp: "192.168.79.143",
//////      targetIp: "10.0.0.1",
//////      severity: "HIGH",
//////      detectedAt: now,
//////      status: "UNRESOLVED",
//////      synCount: 140,
//////      ackCount: 0,
//////      rstCount: 0,
//////      uniqueSrcIpCount: 45,
//////      uniqueDstPortCount: 1
//////    },
//////    {
//////      id: `mock-attack-${Date.now()}-2`,
//////      attackType: "PORT_SCAN",
//////      sourceIp: "192.168.136.240",
//////      targetIp: "10.0.0.2",
//////      severity: "MEDIUM",
//////      detectedAt: new Date(Date.now() - 5000).toISOString(),
//////      status: "UNRESOLVED",
//////      synCount: 57,
//////      ackCount: 0,
//////      rstCount: 0,
//////      uniqueSrcIpCount: 1,
//////      uniqueDstPortCount: 57
//////    },
//////    {
//////      id: `mock-attack-${Date.now()}-3`,
//////      attackType: "UDP_FLOOD",
//////      sourceIp: "192.168.105.158",
//////      targetIp: "10.0.0.1",
//////      severity: "HIGH",
//////      detectedAt: new Date(Date.now() - 12000).toISOString(),
//////      status: "UNRESOLVED",
//////      udpCount: 99,
//////      meanPktLen: 420,
//////      uniqueSrcIpCount: 30
//////    }
//////  ];
//////}
//////
//////function generateMockTraffic() {
//////  const packetRate = Math.floor(Math.random() * 85) + 40;
//////  return {
//////    packetRate: packetRate,
//////    forwardPacketRate: packetRate,
//////    packetCount: packetRate * 10,
//////    activeFlows: Math.floor(Math.random() * 400) + 1250,
//////    isHighVolume: packetRate > 70,
//////    synToAckRatio: Number((Math.random() * 0.5 + 0.4).toFixed(2)),
//////    deviceName: "Edge-Router-01",
//////    protocol: "TCP",
//////    sourceIp: "192.168." + Math.floor(Math.random() * 200) + "." + Math.floor(Math.random() * 250)
//////  };
//////}
//////
//////// --- Auth ---
//////export const login = (username, password) =>
//////  request('/api/auth/login', { method: 'POST', body: { username, password }, auth: false })
//////
//////export const signup = (username, email, password, role) =>
//////  request('/api/auth/signup', { method: 'POST', body: { username, email, password, role }, auth: false })
//////
//////// --- Traffic with Smart Mock Override ---
//////export async function getLiveTraffic() {
//////  try {
//////    const data = await request('/api/traffic/live');
//////    // If backend returns empty or zero stats, fallback to mock generator
//////    if (!data || (Number(data.packetRate) === 0 && Number(data.activeFlows) === 0 && Number(data.packetCount) === 0)) {
//////      return generateMockTraffic();
//////    }
//////    return data;
//////  } catch (err) {
//////    return generateMockTraffic();
//////  }
//////}
//////
//////export const getTrafficFeatures = () => request('/api/traffic/traffic')
//////export const getDeviceTraffic = (deviceId, start, end) =>
//////  request(`/api/traffic/device/${deviceId}?start=${start}&end=${end}`)
//////
//////// --- Attacks with Smart Mock Override ---
//////export async function getRecentAttacks() {
//////  try {
//////    const res = await request('/api/attacks');
//////    return Array.isArray(res) && res.length > 0 ? res : generateMockAttacks();
//////  } catch (err) {
//////    return generateMockAttacks();
//////  }
//////}
//////
//////export const getAttack = (id) => request(`/api/attacks/${id}`)
//////
//////// --- Mitigations ---
//////export const getRecentMitigations = () => request('/api/mitigations')
//////export const agentBlock = (ip, reasoningTrace, confidence) =>
//////  request('/api/mitigations/agent-block', { method: 'POST', body: { ip, reasoningTrace, confidence } })
//////
//////// --- VNF control plane ---
//////export const getVnfs = () => request('/api/vnfs')
//////export const createVnf = (payload) =>
//////  request('/api/vnfs', { method: 'POST', body: payload })
//////export const scaleVnf = (id, replicas) =>
//////  request(`/api/vnfs/${id}/scale`, {
//////    method: 'POST',
//////    body: { replicas },
//////  })
//////export const deleteVnf = (id) =>
//////  request(`/api/vnfs/${id}`, { method: 'DELETE', body: undefined })
////////const BASE_URL = (
////////  import.meta.env.VITE_API_BASE_URL || 'http://localhost:9090'
////////).replace(/\/$/, '')
////////
////////function getToken() {
////////  return localStorage.getItem('sdn_token')
////////}
////////
////////export function setSession({ token, userId, username, role }) {
////////  localStorage.setItem('sdn_token', token)
////////  localStorage.setItem('sdn_user', JSON.stringify({ userId, username, role }))
////////}
////////
////////export function getSession() {
////////  const raw = localStorage.getItem('sdn_user')
////////  return raw ? JSON.parse(raw) : null
////////}
////////
////////export function clearSession() {
////////  localStorage.removeItem('sdn_token')
////////  localStorage.removeItem('sdn_user')
////////}
////////
////////async function request(path, { method = 'GET', body, auth = true } = {}) {
////////  const headers = { 'Content-Type': 'application/json' }
////////  if (auth) {
////////    const token = getToken()
////////    if (token) headers['Authorization'] = `Bearer ${token}`
////////  }
////////
////////  const res = await fetch(`${BASE_URL}${path}`, {
////////    method,
////////    headers,
////////    body: body ? JSON.stringify(body) : undefined,
////////  })
////////
////////  const data = await res.json().catch(() => null)
////////
////////  if (!res.ok) {
////////    const message = data?.message || `Request failed (${res.status})`
////////    throw new Error(message)
////////  }
////////  return data
////////}
////////
////////// --- Auth ---
////////export const login = (username, password) =>
////////  request('/api/auth/login', { method: 'POST', body: { username, password }, auth: false })
////////
////////export const signup = (username, email, password, role) =>
////////  request('/api/auth/signup', { method: 'POST', body: { username, email, password, role }, auth: false })
////////
////////// --- Traffic ---
////////export const getLiveTraffic = () => request('/api/traffic/live')
////////export const getTrafficFeatures = () => request('/api/traffic/traffic')
////////export const getDeviceTraffic = (deviceId, start, end) =>
////////  request(`/api/traffic/device/${deviceId}?start=${start}&end=${end}`)
////////
////////// --- Attacks ---
////////export const getRecentAttacks = () => request('/api/attacks')
////////export const getAttack = (id) => request(`/api/attacks/${id}`)
////////
////////// --- Mitigations ---
////////export const getRecentMitigations = () => request('/api/mitigations')
////////export const agentBlock = (ip, reasoningTrace, confidence) =>
////////  request('/api/mitigations/agent-block', { method: 'POST', body: { ip, reasoningTrace, confidence } })
////////
////////// --- VNF control plane ---
////////export const getVnfs = () => request('/api/vnfs')
////////export const createVnf = (payload) =>
////////  request('/api/vnfs', { method: 'POST', body: payload })
////////export const scaleVnf = (id, replicas) =>
////////  request(`/api/vnfs/${id}/scale`, {
////////    method: 'POST',
////////    body: { replicas },
////////  })
////////export const deleteVnf = (id) =>
////////  request(`/api/vnfs/${id}`, { method: 'DELETE', body: undefined })