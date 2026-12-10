(function (scope) {
  const key = 'piano.practice.v1';
  function all() { try { const value = JSON.parse(localStorage.getItem(key) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } }
  function read(id) { return all()[id] || null; }
  function save(id, value) {
    try { const values = all(); values[id] = { ...value, updatedAt: new Date().toISOString() }; localStorage.setItem(key, JSON.stringify(values)); return true; }
    catch { return false; }
  }
  scope.PianoPracticeStore = Object.freeze({ all, read, save });
})(globalThis);
