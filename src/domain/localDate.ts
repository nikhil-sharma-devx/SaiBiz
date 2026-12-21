/** Today's date on the device clock (YYYY-MM-DD), not UTC. In India the UTC date is still "yesterday" until 5:30 am. */
export const localDateIso = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
