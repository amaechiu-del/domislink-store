export const storeCategories = Object.freeze({
  uncategorized: 'Uncategorized',
  books: 'Books and publications',
  education: 'Courses and study materials',
  software: 'Software and PWAs',
  templates: 'Templates and documents',
  media: 'Media and creative assets',
  services: 'Professional services',
  other: 'Other products',
})
export function isStoreCategory(value) {
  return typeof value === 'string' && Object.hasOwn(storeCategories, value)
}
