const COUNT = new Intl.NumberFormat('en-US');

/** A count with thousands separators, the same whatever the machine's locale. */
export const formatCount = (count: number): string => COUNT.format(count);
