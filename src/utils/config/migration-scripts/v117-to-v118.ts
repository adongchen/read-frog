/**
 * Migration script from v117 to v118.
 *
 * Changes no data. v118 lets an AI action opt in to running when a
 * double-click selects text (`doubleClickTrigger`, on the built-in actions'
 * state and on custom actions). The flag is optional, and a missing one is
 * off, so every existing action behaves as before.
 *
 * The CONFIG_SCHEMA_VERSION bump is what protects sync: an older build
 * refuses a v118 config instead of quietly dropping the flag (the schema
 * strips unknown keys) and uploading the result.
 *
 * IMPORTANT: This is a frozen snapshot. It imports nothing from the evolving
 * application code.
 */
export function migrate(oldConfig: any): any {
  return oldConfig
}
