import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

const EDGE = 80          // px from the top/bottom of the visible area where the list starts scrolling
const SLIDE = 'transform 150ms ease-out'
const settling = new WeakMap()   // row → ends its drop animation

function scrollParent(el) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p
  }
  return null   // the page itself
}

// The copy of the row that follows the pointer. It lives on the body so nothing clips it.
function makeGhost(row, rect, x, y) {
  const layer = document.createElement('div')
  layer.setAttribute('aria-hidden', 'true')
  layer.className = 'fixed inset-0 overflow-hidden pointer-events-none'
  layer.style.zIndex = '1000'
  const box = document.createElement('div')
  box.className = 'absolute top-0 left-0'
  box.style.width = `${rect.width}px`
  const copy = row.cloneNode(true)
  const values = row.querySelectorAll('input, textarea, select')
  copy.querySelectorAll('input, textarea, select').forEach((el, i) => { el.value = values[i].value; el.checked = values[i].checked })
  copy.className += ' bg-stone-800 rounded-lg shadow-2xl ring-2 ring-stone-400'
  copy.style.transformOrigin = `${x - rect.left}px ${y - rect.top}px`
  copy.style.transition = SLIDE
  box.appendChild(copy)
  layer.appendChild(box)
  document.body.appendChild(layer)
  return { layer, box, copy }
}

// Drags the row around `handle` among the rows of its group: the sibling elements with the same
// data-reorder-group. Nothing is reordered until the drop, which calls onMove(from, to) with the
// data-reorder-index of the dragged row and of the row whose place it takes. Returns a cancel function.
function startDrag(handle, { pointerId, clientX, clientY }, onMove, onEnd) {
  const row = handle.closest('[data-reorder-group]')
  settling.get(row)?.()
  const list = row.parentElement
  const rows = [...list.children].filter(el => el.dataset.reorderGroup === row.dataset.reorderGroup)
  const rects = rows.map(el => el.getBoundingClientRect())
  const from = rows.indexOf(row)
  const rect = rects[from]
  const listTop = list.getBoundingClientRect().top
  const scroller = scrollParent(row)
  const ghost = makeGhost(row, rect, clientX, clientY)
  let x = clientX, y = clientY, to = from, frame = null, over = false

  const place = (left, top) => { ghost.box.style.transform = `translate(${left}px, ${top}px)` }
  function update() {
    place(rect.left + x - clientX, rect.top + y - clientY)
    const scrolled = listTop - list.getBoundingClientRect().top
    const top = rect.top + y - clientY + scrolled
    const middle = i => rects[i].top + rects[i].height / 2
    to = from
    while (to < rows.length - 1 && top + rect.height > middle(to + 1)) to++
    if (to === from) while (to > 0 && top < middle(to - 1)) to--
    rows.forEach((el, i) => {
      if (i === from) return
      const shift = i > from && i <= to ? rect.top - rects[from + 1].top
        : i < from && i >= to ? rect.bottom - rects[from - 1].bottom : 0
      el.style.transform = shift ? `translateY(${shift}px)` : ''
    })
  }
  // Only towards where the pointer was moved, and only while there is more of the list that way
  function autoScroll() {
    const view = scroller ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight }
    const top = Math.max(view.top, 0) + EDGE
    const bottom = Math.min(view.bottom, window.innerHeight) - EDGE
    const scrolled = listTop - list.getBoundingClientRect().top
    let by = 0
    if (y > bottom && y > clientY + 8 && rects[rects.length - 1].bottom - scrolled > bottom) by = Math.min((y - bottom) / 5, 16)
    if (y < top && y < clientY - 8 && rects[0].top - scrolled < top) by = -Math.min((top - y) / 5, 16)
    if (by) {
      const target = scroller || document.scrollingElement
      if (target) target.scrollTop += by
      update()
    }
    frame = requestAnimationFrame(autoScroll)
  }

  function finish(drop) {
    if (over) return
    over = true
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancelled)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('contextmenu', noMenu, true)
    document.body.style.userSelect = ''
    const a = Number(row.dataset.reorderIndex), b = Number(rows[to].dataset.reorderIndex)
    rows.forEach(el => { el.style.transition = el.style.transform = '' })
    if (drop && to !== from && row.isConnected && rows[to].isConnected) flushSync(() => onMove(a, b))
    // The ghost glides into the row's place, then gives way to it
    const end = row.getBoundingClientRect()
    if (row.isConnected) {
      ghost.box.style.transition = SLIDE
      place(end.left, end.top)
    }
    ghost.copy.style.transform = ''
    const settle = () => { clearTimeout(timer); settling.delete(row); ghost.layer.remove(); row.style.opacity = '' }
    const timer = setTimeout(settle, row.isConnected ? 150 : 0)
    settling.set(row, settle)
    onEnd()
  }
  function move(e) {
    if (e.pointerId !== pointerId) return
    x = e.clientX; y = e.clientY
    update()
  }
  function up(e) { if (e.pointerId === pointerId) finish(true) }
  function cancelled(e) { if (e.pointerId === pointerId) finish(false) }
  function key(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false) } }
  function noMenu(e) { e.preventDefault() }

  rows.forEach(el => { if (el !== row) el.style.transition = SLIDE })
  row.style.opacity = '0'
  document.body.style.userSelect = 'none'
  place(rect.left, rect.top)
  ghost.copy.getBoundingClientRect()   // applies the starting size, so growing is animated
  ghost.copy.style.transform = 'scale(1.04)'
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancelled)
  window.addEventListener('keydown', key, true)
  window.addEventListener('contextmenu', noMenu, true)
  frame = requestAnimationFrame(autoScroll)
  return () => finish(false)
}

// The ⠿ of a row in a list that can be reordered. Pressing it lifts the row, which then follows the pointer.
// The row needs data-reorder-group and data-reorder-index, see startDrag.
export default function DragHandle({ onMove, title = 'Drag to reorder', className = '' }) {
  const moveRef = useRef(onMove)
  moveRef.current = onMove
  const cancelRef = useRef(null)
  useEffect(() => () => cancelRef.current?.(), [])

  function onPointerDown(e) {
    if (e.button !== 0 || e.isPrimary === false || cancelRef.current) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    cancelRef.current = startDrag(e.currentTarget, e, (from, to) => moveRef.current(from, to), () => { cancelRef.current = null })
  }
  return (
    <span title={title} onPointerDown={onPointerDown}
      onTouchStart={e => e.stopPropagation()}   /* a drag must not count as a tab swipe */
      onClick={e => e.stopPropagation()}
      className={`cursor-grab active:cursor-grabbing touch-none text-stone-600 hover:text-stone-400 select-none shrink-0 text-sm leading-none ${className}`}>⠿</span>
  )
}
