export const TABLE_ROW_HEIGHT_PX = 41
export const TABLE_HEADER_HEIGHT_PX = 41

export function getTableContentHeight(rows = 20): number {
  return rows * TABLE_ROW_HEIGHT_PX + TABLE_HEADER_HEIGHT_PX
}