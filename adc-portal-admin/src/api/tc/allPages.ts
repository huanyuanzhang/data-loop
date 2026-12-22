/** Load every page before exposing a complete selection tree. */
export async function allPages<T>(fetchPage: (pageNo: number) => Promise<{ list: T[]; total: number }>): Promise<T[]> {
  const rows: T[] = []
  for (let pageNo = 1; ; pageNo++) {
    const page = await fetchPage(pageNo)
    rows.push(...(page.list || []))
    if (!page.list?.length || rows.length >= page.total) return rows
  }
}
