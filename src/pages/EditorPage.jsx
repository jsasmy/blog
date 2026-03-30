import { EditorContent, useEditor } from '@tiptap/react'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import TextAlign from '@tiptap/extension-text-align'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useBlog } from '../context/BlogContext.jsx'

const LOCAL_DRAFT_KEY = 'simple-blog-editor-draft'

const toolbarItems = [
  { label: '正文', action: 'paragraph' },
  { label: 'H2', action: 'h2' },
  { label: 'H3', action: 'h3' },
  { label: '加粗', action: 'bold' },
  { label: '斜体', action: 'italic' },
  { label: '引用', action: 'blockquote' },
  { label: '提示块', action: 'callout' },
  { label: '左对齐', action: 'alignLeft' },
  { label: '居中', action: 'alignCenter' },
  { label: '无序列表', action: 'bulletList' },
  { label: '有序列表', action: 'orderedList' },
  { label: '代码块', action: 'codeBlock' },
  { label: '链接', action: 'link' },
  { label: '图片', action: 'image' },
  { label: '分隔线', action: 'divider' },
]

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function looksLikeHtml(value) {
  return /<\/?[a-z][\s\S]*>/i.test(value)
}

function markdownishToHtml(value) {
  if (!value?.trim()) {
    return '<p></p>'
  }

  if (looksLikeHtml(value)) {
    return value
  }

  const lines = value.replace(/\r/g, '').split('\n')
  const blocks = []
  let listBuffer = []
  let orderedBuffer = []

  function flushLists() {
    if (listBuffer.length > 0) {
      blocks.push(`<ul>${listBuffer.map((item) => `<li>${item}</li>`).join('')}</ul>`)
      listBuffer = []
    }
    if (orderedBuffer.length > 0) {
      blocks.push(`<ol>${orderedBuffer.map((item) => `<li>${item}</li>`).join('')}</ol>`)
      orderedBuffer = []
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()

    if (!line) {
      flushLists()
      continue
    }

    if (line.startsWith('### ')) {
      flushLists()
      blocks.push(`<h3>${escapeHtml(line.slice(4))}</h3>`)
      continue
    }

    if (line.startsWith('## ')) {
      flushLists()
      blocks.push(`<h2>${escapeHtml(line.slice(3))}</h2>`)
      continue
    }

    if (line.startsWith('> ')) {
      flushLists()
      blocks.push(`<blockquote><p>${escapeHtml(line.slice(2))}</p></blockquote>`)
      continue
    }

    if (line === '---') {
      flushLists()
      blocks.push('<hr />')
      continue
    }

    if (line.startsWith('- ')) {
      orderedBuffer = []
      listBuffer.push(escapeHtml(line.slice(2)))
      continue
    }

    if (/^\d+\.\s/.test(line)) {
      listBuffer = []
      orderedBuffer.push(escapeHtml(line.replace(/^\d+\.\s/, '')))
      continue
    }

    flushLists()
    blocks.push(`<p>${escapeHtml(line)}</p>`)
  }

  flushLists()
  return blocks.join('') || '<p></p>'
}

function htmlToPlainText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function EditorPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { createPost, fetchPost, importDocument, updatePost, uploadAttachment, uploadImage } = useBlog()
  const imageInputRef = useRef(null)
  const coverInputRef = useRef(null)
  const [title, setTitle] = useState('')
  const [keywords, setKeywords] = useState('')
  const [summary, setSummary] = useState('')
  const [content, setContent] = useState('<p></p>')
  const [fileMeta, setFileMeta] = useState(null)
  const [attachments, setAttachments] = useState([])
  const [status, setStatus] = useState('published')
  const [coverImageUrl, setCoverImageUrl] = useState('')
  const [loading, setLoading] = useState(Boolean(id))
  const [importing, setImporting] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [autosaveMessage, setAutosaveMessage] = useState('')

  const editor = useEditor({
    extensions: [
      StarterKit,
      Link.configure({ openOnClick: false }),
      Image,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: '在这里开始撰写正文内容...' }),
    ],
    content,
    immediatelyRender: false,
    onUpdate({ editor: currentEditor }) {
      setContent(currentEditor.getHTML())
    },
    editorProps: {
      attributes: {
        class: 'tiptap editor-reading-surface',
      },
    },
  })

  const isPublishedPost = id && status === 'published'

  const draftSnapshot = useMemo(
    () => ({ title, keywords, summary, content, attachments, fileMeta, coverImageUrl }),
    [attachments, content, coverImageUrl, fileMeta, keywords, summary, title],
  )

  useEffect(() => {
    if (!editor) {
      return
    }

    if (editor.getHTML() !== content) {
      editor.commands.setContent(content, { emitUpdate: false })
    }
  }, [content, editor])

  useEffect(() => {
    if (!id) {
      const savedDraft = window.localStorage.getItem(LOCAL_DRAFT_KEY)

      if (savedDraft) {
        try {
          const parsed = JSON.parse(savedDraft)
          setTitle(parsed.title || '')
          setKeywords(parsed.keywords || '')
          setSummary(parsed.summary || '')
          setContent(parsed.content || '<p></p>')
          setAttachments(parsed.attachments || [])
          setFileMeta(parsed.fileMeta || null)
          setCoverImageUrl(parsed.coverImageUrl || '')
          setStatus('draft')
          setAutosaveMessage('已恢复上次未提交的草稿')
        } catch {
          window.localStorage.removeItem(LOCAL_DRAFT_KEY)
        }
      }

      return
    }

    let active = true

    async function loadPost() {
      setLoading(true)

      try {
        const post = await fetchPost(id, { admin: true })

        if (!active) {
          return
        }

        setTitle(post.title || '')
        setKeywords((post.keywords || []).join('，'))
        setSummary(post.summary || '')
        setContent(markdownishToHtml(post.content || ''))
        setAttachments(post.attachments || [])
        setStatus(post.status || 'published')
        setCoverImageUrl(post.coverImageUrl || '')
        setFileMeta(
          post.fileUrl
            ? {
                originalFileName: post.originalFileName,
                fileUrl: post.fileUrl,
                storedFileName: post.storedFileName,
                mimeType: post.fileMimeType,
              }
            : null,
        )
      } catch (loadError) {
        if (active) {
          setError(loadError.message)
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    loadPost()

    return () => {
      active = false
    }
  }, [fetchPost, id])

  useEffect(() => {
    if (id || (!title.trim() && !htmlToPlainText(content) && !summary.trim())) {
      return
    }

    const timer = window.setTimeout(() => {
      window.localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draftSnapshot))
      setAutosaveMessage('已自动保存到本地草稿')
    }, 900)

    return () => window.clearTimeout(timer)
  }, [content, draftSnapshot, id, summary, title])

  useEffect(() => {
    if (!id || status !== 'draft' || (!title.trim() && !htmlToPlainText(content))) {
      return
    }

    const timer = window.setTimeout(async () => {
      const normalizedKeywords = keywords
        .split(/[，,]/)
        .map((item) => item.trim())
        .filter(Boolean)

      try {
        await updatePost(id, {
          title,
          summary,
          content,
          attachments,
          coverImageUrl,
          status: 'draft',
          keywords: normalizedKeywords,
          source: fileMeta ? 'import' : 'manual',
          file: fileMeta,
        })
        setAutosaveMessage('草稿已自动保存')
      } catch {
        setAutosaveMessage('自动保存失败，请手动保存草稿')
      }
    }, 1200)

    return () => window.clearTimeout(timer)
  }, [attachments, content, coverImageUrl, fileMeta, id, keywords, status, summary, title, updatePost])

  async function handleEditorImageUpload(event) {
    const file = event.target.files?.[0]

    if (!file || !editor) {
      return
    }

    setUploadingImage(true)
    setError('')

    try {
      const image = await uploadImage(file)
      editor.chain().focus().setImage({ src: image.fileUrl, alt: image.originalFileName }).run()
      setSuccessMessage('图片已插入正文')
    } catch (uploadError) {
      setError(uploadError.message || '图片上传失败')
    } finally {
      setUploadingImage(false)
      event.target.value = ''
    }
  }

  async function handleCoverUpload(event) {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    setUploadingImage(true)
    setError('')

    try {
      const image = await uploadImage(file)
      setCoverImageUrl(image.fileUrl)
      setSuccessMessage('封面图已上传')
    } catch (uploadError) {
      setError(uploadError.message || '封面图上传失败')
    } finally {
      setUploadingImage(false)
      event.target.value = ''
    }
  }

  function applyToolbar(action) {
    if (!editor) {
      return
    }

    switch (action) {
      case 'paragraph':
        editor.chain().focus().setParagraph().run()
        break
      case 'h2':
        editor.chain().focus().toggleHeading({ level: 2 }).run()
        break
      case 'h3':
        editor.chain().focus().toggleHeading({ level: 3 }).run()
        break
      case 'bold':
        editor.chain().focus().toggleBold().run()
        break
      case 'italic':
        editor.chain().focus().toggleItalic().run()
        break
      case 'blockquote':
        editor.chain().focus().toggleBlockquote().run()
        break
      case 'callout':
        editor.chain().focus().insertContent('<blockquote><p>在这里写提示信息</p></blockquote>').run()
        break
      case 'alignLeft':
        editor.chain().focus().setTextAlign('left').run()
        break
      case 'alignCenter':
        editor.chain().focus().setTextAlign('center').run()
        break
      case 'bulletList':
        editor.chain().focus().toggleBulletList().run()
        break
      case 'orderedList':
        editor.chain().focus().toggleOrderedList().run()
        break
      case 'codeBlock':
        editor.chain().focus().toggleCodeBlock().run()
        break
      case 'link': {
        const url = window.prompt('输入链接地址', 'https://')
        if (url) {
          editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
        }
        break
      }
      case 'image':
        imageInputRef.current?.click()
        break
      case 'divider':
        editor.chain().focus().setHorizontalRule().run()
        break
      default:
        break
    }
  }

  async function handleImport(event) {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    setError('')
    setImporting(true)

    try {
      const result = await importDocument(file)
      if (file.name.toLowerCase().endsWith('.pdf')) {
        setFileMeta(result.file)
        setSuccessMessage('PDF 原文件已关联，可继续自己填写文章内容')
      } else {
        setTitle(result.title || '')
        setSummary(result.summary || '')
        setContent(markdownishToHtml(result.content || ''))
        setKeywords((result.keywords || []).join('，'))
        setFileMeta(result.file)
        setSuccessMessage('文档内容已导入编辑区')
      }
    } catch (importError) {
      setError(importError.message || '导入失败，请重试')
    } finally {
      setImporting(false)
      event.target.value = ''
    }
  }

  async function handleAttachmentUpload(event) {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    setError('')
    setSuccessMessage('')
    setUploadingAttachment(true)

    try {
      const uploaded = await uploadAttachment(file)
      setAttachments((current) => [...current, uploaded])
      setSuccessMessage('附件上传成功')
    } catch (uploadError) {
      setError(uploadError.message || '附件上传失败')
    } finally {
      setUploadingAttachment(false)
      event.target.value = ''
    }
  }

  function handleRemoveAttachment(storedFileName) {
    setAttachments((current) => current.filter((item) => item.storedFileName !== storedFileName))
  }

  async function handleSave(nextStatus = status) {
    const normalizedKeywords = keywords
      .split(/[，,]/)
      .map((item) => item.trim())
      .filter(Boolean)

    if (!title.trim() || !htmlToPlainText(content)) {
      setError('标题和正文不能为空')
      return
    }

    const payload = {
      title,
      summary,
      content,
      attachments,
      coverImageUrl,
      status: nextStatus,
      keywords: normalizedKeywords,
      source: fileMeta ? 'import' : 'manual',
      file: fileMeta,
    }

    try {
      if (id) {
        await updatePost(id, payload)
        setStatus(nextStatus)
        setSuccessMessage(nextStatus === 'draft' ? '草稿保存成功' : '文章发布成功')
        if (nextStatus === 'published') {
          window.setTimeout(() => {
            navigate('/admin', { replace: true })
          }, 500)
        }
        return
      }

      const created = await createPost(payload)
      window.localStorage.removeItem(LOCAL_DRAFT_KEY)
      setStatus(nextStatus)
      setSuccessMessage(nextStatus === 'draft' ? '草稿保存成功' : '文章发布成功')
      if (nextStatus === 'draft') {
        navigate(`/admin/editor/${created.id}`, { replace: true })
      } else {
        window.setTimeout(() => {
          navigate('/admin', { replace: true })
        }, 500)
      }
    } catch (saveError) {
      setError(saveError.message || '保存失败')
    }
  }

  return (
    <div className="editor-page">
      <section className="panel editor-panel">
        <div className="section-head left">
          <h1>{id ? '编辑文章' : '新建文章'}</h1>
          <span>{id ? '继续完善这篇文章' : '可直接写作，也可上传 PDF / DOCX 或附件'}</span>
        </div>

        <div className="editor-tools">
          <label className="button button-secondary upload-button">
            {importing ? '正在导入...' : '导入 PDF / DOCX'}
            <input type="file" accept=".pdf,.docx" onChange={handleImport} hidden />
          </label>
          <label className="button button-secondary upload-button">
            {uploadingAttachment ? '正在上传附件...' : '上传附件'}
            <input type="file" onChange={handleAttachmentUpload} hidden />
          </label>
          <label className="button button-secondary upload-button">
            {uploadingImage ? '正在上传图片...' : '上传封面图'}
            <input ref={coverInputRef} type="file" accept="image/*" onChange={handleCoverUpload} hidden />
          </label>
          {!isPublishedPost ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => handleSave('draft')}
              disabled={loading}
            >
              保存草稿
            </button>
          ) : null}
          <button
            type="button"
            className="button button-primary"
            onClick={() => handleSave('published')}
            disabled={loading}
          >
            {isPublishedPost ? '保存更新' : '发布文章'}
          </button>
        </div>

        <div className="editor-status-row">
          {autosaveMessage ? <span className="autosave-note">{autosaveMessage}</span> : <span></span>}
          {successMessage ? <span className="success-note">{successMessage}</span> : null}
        </div>

        <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={handleEditorImageUpload} />

        {coverImageUrl ? (
          <div className="cover-preview">
            <img src={coverImageUrl} alt="文章封面" className="cover-preview-image" />
          </div>
        ) : null}

        {fileMeta ? (
          <div className="import-tip">
            已关联原始文件：
            <a href={fileMeta.fileUrl} target="_blank" rel="noreferrer">
              {fileMeta.originalFileName}
            </a>
          </div>
        ) : null}

        {attachments.length > 0 ? (
          <div className="attachment-list">
            {attachments.map((item) => (
              <div key={item.storedFileName} className="attachment-item">
                <span>{item.originalFileName}</span>
                <button
                  type="button"
                  className="text-button danger"
                  onClick={() => handleRemoveAttachment(item.storedFileName)}
                >
                  移除
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="editor-form editor-reading-form">
          <label className="field">
            <span>标题</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} disabled={loading} />
          </label>

          <label className="field">
            <span>关键词</span>
            <input
              value={keywords}
              onChange={(event) => setKeywords(event.target.value)}
              placeholder="例如：写作，产品，效率"
              disabled={loading}
            />
          </label>

          <label className="field">
            <span>摘要</span>
            <textarea
              rows="3"
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="用于文章列表和标题区展示"
              disabled={loading}
            />
          </label>

          <label className="field field-wide">
            <span>正文</span>
            <div className="editor-toolbar" aria-label="写作工具栏">
              {toolbarItems.map((item) => (
                <button
                  key={item.action}
                  type="button"
                  className="toolbar-button"
                  onClick={() => applyToolbar(item.action)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="rich-editor-shell">
              <EditorContent editor={editor} />
            </div>
          </label>
        </div>

        {error ? <p className="form-error">{error}</p> : null}
      </section>
    </div>
  )
}

export default EditorPage
