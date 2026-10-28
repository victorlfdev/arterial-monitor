import { getServerUrl } from '../constants/server';

async function request(endpoint, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${await getServerUrl()}${endpoint}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });
    const data = await response.json();
    if (!response.ok || data.success === false) {
      const error = new Error(data.error || `Erro HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function fetchAPI(endpoint, options) {
  return request(`/api${endpoint}`, options);
}

export async function getReadings(since, limit = 100, filters = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (since) params.append('since', since);
  if (filters.medication_name) params.append('medication_name', filters.medication_name);
  if (filters.arm) params.append('arm', filters.arm);
  if (filters.date_from) params.append('date_from', filters.date_from);
  if (filters.date_to) params.append('date_to', filters.date_to);
  if (filters.pressure_order) params.append('pressure_order', filters.pressure_order);
  if (filters.offset != null) params.append('offset', String(filters.offset));
  if (filters.after_id != null) params.append('after_id', String(filters.after_id));

  return fetchAPI(`/readings?${params.toString()}`);
}

export async function getReadingsStats(filters = {}) {
  const params = new URLSearchParams();
  if (filters.date_from) params.append('date_from', filters.date_from);
  if (filters.date_to) params.append('date_to', filters.date_to);

  const queryString = params.toString();
  return fetchAPI(`/readings/stats${queryString ? `?${queryString}` : ''}`);
}

export async function getReading(id) {
  return fetchAPI(`/readings/${id}`);
}

export async function createReading(reading) {
  return fetchAPI('/readings', {
    method: 'POST',
    body: reading,
  });
}

export async function updateReading(id, reading) {
  return fetchAPI(`/readings/${id}`, {
    method: 'PUT',
    body: reading,
  });
}

export async function deleteReading(id) {
  return fetchAPI(`/readings/${id}`, {
    method: 'DELETE',
  });
}

export async function getMedications() {
  return fetchAPI('/medications');
}

export async function createMedication(name) {
  return fetchAPI('/medications', {
    method: 'POST',
    body: { name },
  });
}

export async function updateMedication(id, name) {
  return fetchAPI(`/medications/${id}`, {
    method: 'PUT',
    body: { name },
  });
}

export async function deleteMedication(id) {
  return fetchAPI(`/medications/${id}`, {
    method: 'DELETE',
  });
}

export async function checkHealth() {
  try {
    const data = await request('/health');
    return data.status === 'ok';
  } catch {
    return false;
  }
}
