import cors from 'cors'
import Database from 'better-sqlite3'
import dotenv from 'dotenv'
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import mammoth from 'mammoth'
import multer from 'multer'
import { PDFParse } from 'pdf-parse'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '..')
dotenv.config({ path: path.join(rootDir, '.env.production') })
const dataDir = path.join(rootDir, 'server', 'data')
const uploadsDir = path.join(rootDir, 'server', 'uploads')
const dbPath = path.join(dataDir, 'blog.db')
const distDir = path.join(rootDir, 'dist')

fs.mkdirSync(dataDir, { recursive: true })
fs.mkdirSync(uploadsDir, { recursive: true })

const app = express()
const db = new Database(dbPath)
const port = process.env.PORT || 4000
const defaultAdminUsername = process.env.BLOG_ADMIN_USERNAME || 'admin'
const defaultAdminPassword = process.env.BLOG_ADMIN_PASSWORD || 'admin123'

db.exec(`
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    content TEXT NOT NULL,
    html_preview TEXT,
    keywords_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL,
    original_file_name TEXT,
    stored_file_name TEXT,
    file_mime_type TEXT,
    file_url TEXT,
    pdf_preview_json TEXT,
    attachments_json TEXT,
    cover_image_url TEXT
  )
`)

const postColumns = db.prepare('PRAGMA table_info(posts)').all()
if (!postColumns.some((column) => column.name === 'pdf_preview_json')) {
  db.exec('ALTER TABLE posts ADD COLUMN pdf_preview_json TEXT')
}
if (!postColumns.some((column) => column.name === 'attachments_json')) {
  db.exec('ALTER TABLE posts ADD COLUMN attachments_json TEXT')
}
if (!postColumns.some((column) => column.name === 'status')) {
  db.exec("ALTER TABLE posts ADD COLUMN status TEXT DEFAULT 'published'")
}
if (!postColumns.some((column) => column.name === 'cover_image_url')) {
  db.exec('ALTER TABLE posts ADD COLUMN cover_image_url TEXT')
}

db.exec(`
  CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    blog_name TEXT NOT NULL,
    blog_mark TEXT NOT NULL,
    blog_description TEXT NOT NULL,
    home_title TEXT NOT NULL,
    home_intro TEXT NOT NULL
  )
`)

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL
  )
`)

const countRow = db.prepare('SELECT COUNT(*) AS count FROM posts').get()

if (countRow.count === 0) {
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO posts (
      id, slug, title, summary, content, html_preview, keywords_json,
      created_at, updated_at, clicks, source, original_file_name,
      stored_file_name, file_mime_type, file_url, pdf_preview_json, attachments_json, status, cover_image_url
    ) VALUES (
      @id, @slug, @title, @summary, @content, @htmlPreview, @keywordsJson,
      @createdAt, @updatedAt, @clicks, @source, @originalFileName,
      @storedFileName, @fileMimeType, @fileUrl, @pdfPreviewJson, @attachmentsJson, @status, @coverImageUrl
    )
  `).run({
    id: crypto.randomUUID(),
    slug: '欢迎使用简博客',
    title: '欢迎使用简博客',
    summary: '这是一个支持后台同步、文档导入和中文搜索排序的博客系统。',
    content: '## 开始使用\n\n你可以直接新建文章，也可以导入 PDF 或 DOCX 文档。',
    htmlPreview: '',
    keywordsJson: JSON.stringify(['博客', '入门', '同步']),
    createdAt: now,
    updatedAt: now,
    clicks: 1,
    source: 'manual',
    originalFileName: null,
    storedFileName: null,
    fileMimeType: null,
    fileUrl: null,
    pdfPreviewJson: JSON.stringify([]),
    attachmentsJson: JSON.stringify([]),
    status: 'published',
    coverImageUrl: null,
  })
}

const settingsRow = db.prepare('SELECT COUNT(*) AS count FROM site_settings').get()

if (settingsRow.count === 0) {
  db.prepare(`
    INSERT INTO site_settings (id, blog_name, blog_mark, blog_description, home_title, home_intro)
    VALUES (1, @blogName, @blogMark, @blogDescription, @homeTitle, @homeIntro)
  `).run({
    blogName: '简博客',
    blogMark: '简',
    blogDescription: '记录想法、经验与长期写作',
    homeTitle: '欢迎来到我的博客',
    homeIntro: '这里展示我发布的文章，支持按标题或关键词搜索，也可以按时间和阅读热度排序。',
  })
}

const adminRow = db.prepare('SELECT COUNT(*) AS count FROM admin_users').get()

if (adminRow.count === 0) {
  db.prepare(`
    INSERT INTO admin_users (id, username, password_hash)
    VALUES (1, @username, @passwordHash)
  `).run({
    username: defaultAdminUsername,
    passwordHash: crypto.createHash('sha256').update(defaultAdminPassword).digest('hex'),
  })
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadsDir),
    filename: (_req, file, callback) => {
      callback(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '-')}`)
    },
  }),
})

app.use(cors())
app.use(express.json({ limit: '10mb' }))

app.get('/uploads/:fileName', (req, res) => {
  const filePath = path.join(uploadsDir, req.params.fileName)

  if (!fs.existsSync(filePath)) {
    res.status(404).json({ message: '文件不存在' })
    return
  }

  const post = db.prepare('SELECT * FROM posts').all().map(rowToPost).find((item) => {
    if (item.storedFileName === req.params.fileName) {
      return true
    }

    return (item.attachments || []).some((attachment) => attachment.storedFileName === req.params.fileName)
  })

  const matchedAttachment = post?.attachments?.find((attachment) => attachment.storedFileName === req.params.fileName)
  const downloadName = matchedAttachment?.originalFileName || post?.originalFileName || req.params.fileName
  const encodedName = encodeURIComponent(downloadName)

  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodedName}`)
  res.sendFile(filePath)
})

function rowToPost(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    content: row.content,
    htmlPreview: row.html_preview,
    keywords: JSON.parse(row.keywords_json || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clicks: row.clicks,
    source: row.source,
    originalFileName: row.original_file_name,
    storedFileName: row.stored_file_name,
    fileMimeType: row.file_mime_type,
    fileUrl: row.file_url,
    pdfPreviewImages: JSON.parse(row.pdf_preview_json || '[]'),
    attachments: JSON.parse(row.attachments_json || '[]'),
    status: row.status || 'published',
    coverImageUrl: row.cover_image_url || '',
  }
}

function getSiteSettings() {
  return db.prepare('SELECT * FROM site_settings WHERE id = 1').get()
}

function getAdminUser() {
  return db.prepare('SELECT * FROM admin_users WHERE id = 1').get()
}

function getAdminToken() {
  const user = getAdminUser()
  return crypto.createHash('sha256').update(`${user.username}:${user.password_hash}`).digest('hex')
}

function slugify(text) {
  const normalized = text
    .toLowerCase()
    .trim()
    .replace(/[^\w\u4e00-\u9fa5\s-]/g, '')
    .replace(/\s+/g, '-')

  return normalized || `article-${Date.now()}`
}

function extractKeywords(text) {
  const words = text
    .replace(/[\r\n]/g, ' ')
    .split(/[\s，。、“”‘’；：！？,.!?:;()（）【】[]"']+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2)

  return [...new Set(words)].slice(0, 6)
}

function extractTitle(text, fallback) {
  const firstLine = text
    .split(/\n+/)
    .map((line) => line.trim())
    .find(Boolean)

  return (firstLine || fallback || '未命名文章').slice(0, 80)
}

function extractSummary(text) {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.slice(0, 120) || '暂无摘要'
}

function textToMarkdown(text) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\n/g, ' ').trim())
    .filter(Boolean)

  return paragraphs.map((paragraph, index) => (index === 0 ? `## ${paragraph}` : paragraph)).join('\n\n')
}

function cleanupPdfText(text) {
  const lines = text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const merged = []

  for (const line of lines) {
    if (/^\d+$/.test(line)) {
      continue
    }

    const prev = merged[merged.length - 1]
    if (prev && !/[。！？：；]$/.test(prev) && line.length < 28) {
      merged[merged.length - 1] = `${prev}${line}`
      continue
    }

    merged.push(line)
  }

  return merged.join('\n\n')
}

async function convertDocx(filePath) {
  const buffer = fs.readFileSync(filePath)
  const htmlResult = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.inline(async (image) => ({
        src: `data:${image.contentType};base64,${await image.read('base64')}`,
      })),
    },
  )
  const textResult = await mammoth.extractRawText({ buffer })
  return {
    htmlPreview: htmlResult.value,
    text: textResult.value,
  }
}

async function convertPdf(filePath) {
  const buffer = fs.readFileSync(filePath)
  const parser = new PDFParse({ data: buffer })
  const result = await parser.getText()
  const screenshots = await parser.getScreenshot({ imageDataUrl: false, imageBuffer: true })
  await parser.destroy()

  const previewImages = (screenshots.pages || []).map((page, index) => {
    const previewFileName = `${path.basename(filePath, path.extname(filePath))}-page-${index + 1}.png`
    const previewPath = path.join(uploadsDir, previewFileName)
    fs.writeFileSync(previewPath, page.data)
    return `/uploads/${previewFileName}`
  })

  return {
    htmlPreview: '',
    text: cleanupPdfText(result.text),
    pdfPreviewImages: previewImages,
  }
}

function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token']

  if (token !== getAdminToken()) {
    res.status(401).json({ message: '没有管理权限，请先登录后台' })
    return
  }

  next()
}

async function parseImportedFile(file) {
  const lowerName = file.originalname.toLowerCase()
  let converted

  if (lowerName.endsWith('.docx')) {
    converted = await convertDocx(file.path)
  } else if (lowerName.endsWith('.pdf')) {
    converted = await convertPdf(file.path)
  } else {
    throw new Error('仅支持 PDF 或 DOCX 文件')
  }

  const text = converted.text.replace(/\r/g, '').trim()
  return {
    title: extractTitle(text, file.originalname.replace(/\.(pdf|docx)$/i, '')),
    summary: extractSummary(text),
    content: textToMarkdown(text),
    htmlPreview: converted.htmlPreview,
    pdfPreviewImages: converted.pdfPreviewImages || [],
    keywords: extractKeywords(text),
    file: {
      originalFileName: file.originalname,
      storedFileName: path.basename(file.path),
      mimeType: file.mimetype,
      fileUrl: `/uploads/${path.basename(file.path)}`,
    },
  }
}

function buildOrder(sort) {
  switch (sort) {
    case 'time-asc':
      return 'created_at ASC'
    case 'click-desc':
      return 'clicks DESC, created_at DESC'
    case 'click-asc':
      return 'clicks ASC, created_at DESC'
    default:
      return 'created_at DESC'
  }
}

function listPosts(search = '', sort = 'time-desc') {
  const orderBy = buildOrder(sort)
  const trimmed = search.trim()

  if (!trimmed) {
    return db.prepare(`SELECT * FROM posts ORDER BY ${orderBy}`).all().map(rowToPost)
  }

  const like = `%${trimmed}%`
  return db
    .prepare(
      `SELECT * FROM posts
       WHERE title LIKE @like OR summary LIKE @like OR keywords_json LIKE @like
       ORDER BY ${orderBy}`,
    )
    .all({ like })
    .map(rowToPost)
}

function listPublicPosts(search = '', sort = 'time-desc') {
  return listPosts(search, sort).filter((post) => post.status !== 'draft')
}

function getPost(id) {
  const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(id)
  return row ? rowToPost(row) : null
}

function isAdminRequest(req) {
  return req.headers['x-admin-token'] === getAdminToken()
}

function saveUploadedFile(file) {
  return {
    originalFileName: file.originalname,
    storedFileName: path.basename(file.path),
    mimeType: file.mimetype,
    fileUrl: `/uploads/${path.basename(file.path)}`,
  }
}

app.get('/api/site-settings', (_req, res) => {
  res.json(getSiteSettings())
})

app.put('/api/site-settings', requireAdmin, (req, res) => {
  const {
    blogName = '简博客',
    blogMark = '简',
    blogDescription = '',
    homeTitle = '欢迎来到我的博客',
    homeIntro = '',
  } = req.body ?? {}

  db.prepare(`
    UPDATE site_settings SET
      blog_name = @blogName,
      blog_mark = @blogMark,
      blog_description = @blogDescription,
      home_title = @homeTitle,
      home_intro = @homeIntro
    WHERE id = 1
  `).run({
    blogName: blogName.trim() || '简博客',
    blogMark: blogMark.trim().slice(0, 2) || '简',
    blogDescription: blogDescription.trim(),
    homeTitle: homeTitle.trim() || '欢迎来到我的博客',
    homeIntro: homeIntro.trim(),
  })

  res.json(getSiteSettings())
})

app.get('/api/posts', (req, res) => {
  const { search = '', sort = 'time-desc' } = req.query
  const data = isAdminRequest(req)
    ? listPosts(String(search), String(sort))
    : listPublicPosts(String(search), String(sort))
  res.json(data)
})

app.get('/api/posts/:id', (req, res) => {
  const post = getPost(req.params.id)

  if (!post || (post.status === 'draft' && !isAdminRequest(req))) {
    res.status(404).json({ message: '文章不存在' })
    return
  }

  res.json(post)
})

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body ?? {}
  const adminUser = getAdminUser()
  const passwordHash = crypto.createHash('sha256').update(password || '').digest('hex')

  if (username !== adminUser.username || passwordHash !== adminUser.password_hash) {
    res.status(401).json({ message: '账号或密码错误' })
    return
  }

  res.json({ token: getAdminToken(), username: adminUser.username })
})

app.get('/api/admin/session', requireAdmin, (_req, res) => {
  const adminUser = getAdminUser()
  res.json({ username: adminUser.username })
})

app.post('/api/posts/:id/click', (req, res) => {
  const post = getPost(req.params.id)

  if (!post) {
    res.status(404).json({ message: '文章不存在' })
    return
  }

  db.prepare('UPDATE posts SET clicks = clicks + 1 WHERE id = ?').run(req.params.id)
  res.json(getPost(req.params.id))
})

app.post('/api/import', requireAdmin, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ message: '请上传文件' })
      return
    }

    const result = await parseImportedFile(req.file)
    res.json(result)
  } catch (error) {
    res.status(400).json({ message: error.message || '导入失败' })
  }
})

app.post('/api/upload/pdf-source', requireAdmin, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ message: '请上传 PDF 文件' })
      return
    }

    if (!req.file.originalname.toLowerCase().endsWith('.pdf')) {
      res.status(400).json({ message: '这里只支持上传 PDF 原文件' })
      return
    }

    const converted = await convertPdf(req.file.path)

    res.json({
      file: saveUploadedFile(req.file),
      pdfPreviewImages: converted.pdfPreviewImages || [],
    })
  } catch (error) {
    res.status(400).json({ message: error.message || 'PDF 上传失败' })
  }
})

app.post('/api/upload/attachment', requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ message: '请先选择文件' })
    return
  }

  res.json(saveUploadedFile(req.file))
})

app.post('/api/upload/image', requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ message: '请先选择图片文件' })
    return
  }

  if (!req.file.mimetype.startsWith('image/')) {
    res.status(400).json({ message: '这里只支持上传图片' })
    return
  }

  res.json(saveUploadedFile(req.file))
})

app.post('/api/posts', requireAdmin, (req, res) => {
  const now = new Date().toISOString()
  const {
    title,
    summary,
    content,
    htmlPreview = '',
    pdfPreviewImages = [],
    attachments = [],
    status = 'published',
    coverImageUrl = '',
    keywords = [],
    source = 'manual',
    file,
  } = req.body

  if (!title?.trim() || !content?.trim()) {
    res.status(400).json({ message: '标题和正文不能为空' })
    return
  }

  const id = crypto.randomUUID()

  db.prepare(`
    INSERT INTO posts (
      id, slug, title, summary, content, html_preview, keywords_json,
      created_at, updated_at, clicks, source, original_file_name,
      stored_file_name, file_mime_type, file_url, pdf_preview_json, attachments_json, status, cover_image_url
    ) VALUES (
      @id, @slug, @title, @summary, @content, @htmlPreview, @keywordsJson,
      @createdAt, @updatedAt, 0, @source, @originalFileName,
      @storedFileName, @fileMimeType, @fileUrl, @pdfPreviewJson, @attachmentsJson, @status, @coverImageUrl
    )
  `).run({
    id,
    slug: slugify(title),
    title: title.trim(),
    summary: (summary || extractSummary(content)).trim(),
    content,
    htmlPreview,
    keywordsJson: JSON.stringify(keywords),
    createdAt: now,
    updatedAt: now,
    source,
    originalFileName: file?.originalFileName || null,
    storedFileName: file?.storedFileName || null,
    fileMimeType: file?.mimeType || null,
    fileUrl: file?.fileUrl || null,
    pdfPreviewJson: JSON.stringify(pdfPreviewImages),
    attachmentsJson: JSON.stringify(attachments),
    status,
    coverImageUrl,
  })

  res.status(201).json(getPost(id))
})

app.put('/api/posts/:id', requireAdmin, (req, res) => {
  const existing = getPost(req.params.id)

  if (!existing) {
    res.status(404).json({ message: '文章不存在' })
    return
  }

  const {
    title,
    summary,
    content,
    htmlPreview = '',
    pdfPreviewImages = existing.pdfPreviewImages || [],
    attachments = existing.attachments || [],
    status = existing.status || 'published',
    coverImageUrl = existing.coverImageUrl || '',
    keywords = [],
    source = existing.source,
    file,
  } = req.body

  const keptAttachmentNames = new Set(attachments.map((item) => item.storedFileName))
  for (const attachment of existing.attachments || []) {
    if (attachment.storedFileName && !keptAttachmentNames.has(attachment.storedFileName)) {
      const attachmentPath = path.join(uploadsDir, attachment.storedFileName)
      if (fs.existsSync(attachmentPath)) {
        fs.unlinkSync(attachmentPath)
      }
    }
  }

  db.prepare(`
    UPDATE posts SET
      slug = @slug,
      title = @title,
      summary = @summary,
      content = @content,
      html_preview = @htmlPreview,
      keywords_json = @keywordsJson,
      updated_at = @updatedAt,
      source = @source,
      original_file_name = @originalFileName,
      stored_file_name = @storedFileName,
      file_mime_type = @fileMimeType,
      file_url = @fileUrl,
      pdf_preview_json = @pdfPreviewJson,
      attachments_json = @attachmentsJson,
      status = @status,
      cover_image_url = @coverImageUrl
    WHERE id = @id
  `).run({
    id: req.params.id,
    slug: slugify(title),
    title: title.trim(),
    summary: (summary || extractSummary(content)).trim(),
    content,
    htmlPreview,
    keywordsJson: JSON.stringify(keywords),
    updatedAt: new Date().toISOString(),
    source,
    originalFileName: file?.originalFileName || null,
    storedFileName: file?.storedFileName || null,
    fileMimeType: file?.mimeType || null,
    fileUrl: file?.fileUrl || null,
    pdfPreviewJson: JSON.stringify(pdfPreviewImages),
    attachmentsJson: JSON.stringify(attachments),
    status,
    coverImageUrl,
  })

  res.json(getPost(req.params.id))
})

app.delete('/api/posts/:id', requireAdmin, (req, res) => {
  const existing = getPost(req.params.id)

  if (!existing) {
    res.status(404).json({ message: '文章不存在' })
    return
  }

  if (existing.storedFileName) {
    const filePath = path.join(uploadsDir, existing.storedFileName)
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  }

  for (const previewUrl of existing.pdfPreviewImages || []) {
    const previewFilePath = path.join(rootDir, previewUrl.replace(/^\//, ''))
    if (fs.existsSync(previewFilePath)) {
      fs.unlinkSync(previewFilePath)
    }
  }

  for (const attachment of existing.attachments || []) {
    if (attachment.storedFileName) {
      const attachmentPath = path.join(uploadsDir, attachment.storedFileName)
      if (fs.existsSync(attachmentPath)) {
        fs.unlinkSync(attachmentPath)
      }
    }
  }

  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id)
  res.json({ success: true })
})

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))

  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      next()
      return
    }

    res.sendFile(path.join(distDir, 'index.html'))
  })
}

app.listen(port, () => {
  console.log(`Blog server running at http://localhost:${port}`)
})
