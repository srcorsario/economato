/**
 * Calendario de servicio de economato.
 *
 * Por defecto economato trabaja de lunes a viernes. Los departamentos pueden
 * hacer el pedido la noche anterior a un día de servicio: de domingo a jueves.
 * Las excepciones puntuales (festivos, puentes, días extra) se guardan por fecha.
 */

export const DIAS_SERVICIO_POR_DEFECTO = [1, 2, 3, 4, 5];

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function sumarDias(dateStr, days) {
  const date = new Date(`${dateStr}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function normalizarCalendario(input) {
  const serviceDays = Array.isArray(input?.weekly?.serviceDays)
    ? [...new Set(input.weekly.serviceDays.map(Number).filter((n) => n >= 0 && n <= 6))]
    : DIAS_SERVICIO_POR_DEFECTO;
  const exceptions = {};
  for (const [date, value] of Object.entries(input?.exceptions || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!value || typeof value.working !== 'boolean') continue;
    exceptions[date] = {
      working: value.working,
      note: String(value.note || '').slice(0, 200),
    };
  }
  return {
    weekly: { serviceDays: serviceDays.length ? serviceDays : DIAS_SERVICIO_POR_DEFECTO },
    exceptions,
  };
}

export function fechaUTC(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`);
}

export function esDiaServicio(dateStr, calendar) {
  const normalized = normalizarCalendario(calendar);
  const exception = normalized.exceptions[dateStr];
  if (exception) return exception.working;
  return normalized.weekly.serviceDays.includes(fechaUTC(dateStr).getUTCDay());
}

export function puedePedir(dateStr, calendar) {
  const normalized = normalizarCalendario(calendar);
  const currentException = normalized.exceptions[dateStr];
  if (currentException && !currentException.working) return false;
  const next = sumarDias(dateStr, 1);
  if (!esDiaServicio(next, normalized)) return false;
  const weekday = fechaUTC(dateStr).getUTCDay();
  const isDefaultOrderDay = [0, 1, 2, 3, 4].includes(weekday); // domingo a jueves
  const currentSpecial = currentException?.working === true;
  const nextSpecial = normalized.exceptions[next]?.working === true;
  return isDefaultOrderDay || currentSpecial || nextSpecial;
}

export function notaCalendario(dateStr, calendar) {
  return normalizarCalendario(calendar).exceptions[dateStr]?.note || '';
}

export function calendarioMes(mes, calendar) {
  const [year, month] = mes.split('-').map(Number);
  const total = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const normalized = normalizarCalendario(calendar);
  const days = [];
  for (let day = 1; day <= total; day += 1) {
    const date = `${mes}-${pad2(day)}`;
    const exception = normalized.exceptions[date] || null;
    days.push({
      date,
      day,
      service: esDiaServicio(date, normalized),
      order: puedePedir(date, normalized),
      exception,
      note: exception?.note || '',
    });
  }
  return days;
}

export function proximoDiaPedido(desde, calendar) {
  for (let i = 0; i <= 60; i += 1) {
    const date = sumarDias(desde, i);
    if (puedePedir(date, calendar)) return date;
  }
  return null;
}
