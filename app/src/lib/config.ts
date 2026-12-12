/** Order first, invoice later. Off until migration 021 is live: set VITE_ORDER_SPLIT=true to turn it on. */
export const ORDER_SPLIT = import.meta.env.VITE_ORDER_SPLIT === 'true'

/** Client Instagram names and next-visit reminders. Off until migration 026 is live: set VITE_CLIENT_FOLLOWUP=true to turn it on. */
export const CLIENT_FOLLOWUP = import.meta.env.VITE_CLIENT_FOLLOWUP === 'true'

/** Trials (sale-or-return). Off until migrations 027 and 028 are live: set VITE_TRIALS=true to turn it on. */
export const TRIALS = import.meta.env.VITE_TRIALS === 'true'

// Lists the owner will confirm in the blueprint. Change here, nowhere else.
export const OUTLET_TYPES = ['Retail', 'Semi-Wholesale', 'Wholesale']

export const PROVINCES = [
  'Erbil', 'Duhok', 'Sulaymaniyah', 'Halabja', 'Kirkuk', 'Nineveh', 'Baghdad',
  'Basra', 'Najaf', 'Karbala', 'Babil', 'Anbar', 'Diyala', 'Saladin', 'Wasit',
  'Maysan', 'Dhi Qar', 'Muthanna', 'Qadisiyyah',
]

/** Two shops closer than this are treated as a possible duplicate. */
export const DUPLICATE_RADIUS_M = 50
