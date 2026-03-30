const markdownModules = import.meta.glob('../content/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const contentBySlug = Object.fromEntries(
  Object.entries(markdownModules).map(([path, content]) => {
    const slug = path.split('/').pop().replace('.md', '')
    return [slug, content]
  }),
)

const posts = [
  {
    slug: 'digital-garden-with-returning-readers',
    title: 'Build a digital garden that earns repeat visits',
    excerpt:
      'A homepage should not just announce new work. It should help readers discover your thinking, trust your taste, and find a reason to return.',
    category: 'Publishing',
    tags: ['writing', 'blogging', 'design'],
    publishedAt: '2026-03-28',
    readTime: '8 min read',
    featured: true,
  },
  {
    slug: 'writing-workflow-for-busy-weeks',
    title: 'Design a writing workflow that survives busy weeks',
    excerpt:
      'The right workflow does not chase perfect discipline. It lowers the friction to start, resume, and finish.',
    category: 'Writing',
    tags: ['workflow', 'notes'],
    publishedAt: '2026-03-22',
    readTime: '6 min read',
  },
  {
    slug: 'softer-landing-pages-for-personal-publishing',
    title: 'The case for softer landing pages in personal publishing',
    excerpt:
      'Not every homepage needs to perform like a startup funnel. Some should feel like a quiet invitation into someone else’s thinking.',
    category: 'Design',
    tags: ['ui', 'editorial'],
    publishedAt: '2026-03-17',
    readTime: '5 min read',
  },
  {
    slug: 'turning-research-notes-into-readable-posts',
    title: 'Turn research notes into posts worth reading',
    excerpt:
      'Raw notes are useful to you. Published writing must also be useful to someone else, which means turning fragments into a guided experience.',
    category: 'Research',
    tags: ['writing', 'research'],
    publishedAt: '2026-03-09',
    readTime: '7 min read',
  },
  {
    slug: 'organizing-drafts-references-and-visual-inspiration',
    title: 'How I organize drafts, references, and visual inspiration',
    excerpt:
      'The goal is not a perfect second brain. It is a lightweight system that helps useful material reappear when you need it.',
    category: 'Systems',
    tags: ['workflow', 'knowledge'],
    publishedAt: '2026-03-02',
    readTime: '4 min read',
  },
]

const hydratedPosts = posts.map((post) => ({
  ...post,
  content: contentBySlug[post.slug] ?? 'Content coming soon.',
}))

export const categories = [...new Set(hydratedPosts.map((post) => post.category))]

export function getAllPosts() {
  return [...hydratedPosts].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))
}

export function getFeaturedPost() {
  return hydratedPosts.find((post) => post.featured) ?? getAllPosts()[0]
}

export function getPostBySlug(slug) {
  return hydratedPosts.find((post) => post.slug === slug)
}

export function getRelatedPosts(slug) {
  const current = getPostBySlug(slug)

  if (!current) {
    return []
  }

  return getAllPosts()
    .filter((post) => post.slug !== slug)
    .filter(
      (post) =>
        post.category === current.category ||
        post.tags.some((tag) => current.tags.includes(tag)),
    )
    .slice(0, 3)
}

export function formatDate(date) {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}
