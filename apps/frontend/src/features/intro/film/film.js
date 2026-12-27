import { drawEdges } from '../edges'
import './film.css'

/*
 * Tanıtım filmi (karar #99): kulaklık, saat, ayakkabı ve koltuk; sessiz, kaydırdıkça ilerler, geri kaydırınca geri gider. Sayfadan
 * ayrı, kendi çerçevesinde çalışır (tanitim.html); açan taraf `../intro-film.tsx`. Görseller film açılınca iner. Yalnız hareket
 * varken çizer: durunca işlemci boştadır. Film siteye `tanitim:opened | ready | continue | skip | error` mesajı gönderir.
 */
const PICTURES = import.meta.glob('./images/*.webp', { eager: true, query: '?url', import: 'default' })
const FONT = '"Libre Franklin Variable","Helvetica Neue",Arial,sans-serif'
const $ = (x) => document.querySelector(x),
  cv = $('[role=slider]')
let c = cv.getContext('2d', { alpha: false })
const clamp = (x) => Math.min(1, Math.max(0, x)),
  ease = (x) => {
    x = clamp(x)
    return x * x * x * (10 + x * (6 * x - 15))
  },
  pi = Math.PI
const path = (s) => new Path2D(s)
const band = path(
  'M487 355L496 292C543 143 694 46 875 89C1008 118 1096 218 1154 319L1197 391L1190 396L1199 415L1177 421L1166 400L1158 403Q1123 389 1093 392L1076 368C983 246 859 167 755 179C673 187 645 211 599 289L584 348L572 355L571 364C592 375 577 421 541 417Q509 415 514 382L522 365Z',
)
const left = path(
  'M578 399C629 359 681 340 742 350C851 366 923 492 925 615C931 726 870 820 785 824L668 824C567 804 480 693 486 568Q490 462 578 399Z',
)
const right = path('M906 736C872 676 911 512 990 438C1062 369 1169 383 1213 465C1264 561 1218 696 1145 765C1063 843 944 809 906 736Z')
function clip(p) {
  c.save()
  c.clip(p)
  c.drawImage(src, 0, 0, 1672, 941)
  c.restore()
}
function oval(x, y, w, h, fill, angle = 0) {
  c.beginPath()
  c.ellipse(x, y, w, h, angle, 0, pi * 2)
  c.fillStyle = fill
  c.fill()
}
function grad(x, y, r, stops) {
  let g = c.createLinearGradient(x, y - r, x, y + r)
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s))
  return g
}
const metal = ['#966f49', '#fff3d0', '#71543b', '#ceb18a', '#593a29', '#e5bd8a', '#422c1a', '#221609', '#0e0c08']
function shadow(x, y, w, h, alpha) {
  c.save()
  c.translate(x, y)
  c.scale(w, h)
  let g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, 'rgba(10,4,1,' + alpha + ')')
  g.addColorStop(1, 'rgba(12,6,2,0)')
  oval(0, 0, 1, 1, g)
  c.restore()
}
function local(x, y, dx, dy, rot, scale, fn) {
  c.save()
  c.translate(x + dx, y + dy)
  c.rotate(rot)
  c.scale(scale, scale)
  c.translate(-x, -y)
  fn()
  c.restore()
}
// Tornalanmış, silindir kenarlı parçanın dik izdüşümü
let probe,
  grainTile,
  orbit = 0
function probeRoom() {
  const a = document.createElement('canvas')
  a.width = 96
  a.height = 54
  const d = a.getContext('2d', { willReadFrequently: true })
  d.drawImage(bg, 0, 0, 96, 54)
  probe = d.getImageData(0, 0, 96, 54).data
  a.width = 192
  a.height = 256
  let image = d.createImageData(192, 256),
    s = 41
  for (let i = 0; i < image.data.length; i += 4) {
    s = (16807 * s) % 2147483647
    let l = (s / 2147483647) * 255
    image.data.set([l, l, l, 24], i)
  }
  d.putImageData(image, 0, 0)
  grainTile = a
}
function metalLight(r, yaw, roll) {
  if (!probe) probeRoom()
  const g = c.createLinearGradient(0, -r, 0, r),
    co = Math.cos(yaw),
    si = Math.sin(yaw)
  for (let i = 0; i <= 72; i++) {
    let t = i / 36 - 1,
      h = Math.sqrt(Math.max(0, 1 - t * t)),
      nx = h * co,
      ny = t,
      nz = h * si
    const rx = 2 * nz * (nx * Math.cos(roll) - ny * Math.sin(roll)),
      ry = 2 * nz * (nx * Math.sin(roll) + ny * Math.cos(roll))
    const u = clamp(0.44 + 0.43 * rx + 0.13 * orbit),
      v = clamp(0.52 + 0.51 * ry)
    let j = (Math.round(u * 95) + 96 * Math.round(v * 53)) * 4
    let f = 0.14 + 0.86 * (1 - nz) ** 5
    let stripe =
      Math.exp(-(((ry + 0.53 - orbit * 0.21) / 0.14) ** 2)) * 0.67 + Math.exp(-(((ry - 0.13 + orbit * 0.08) / 0.085) ** 2)) * 0.24
    const light = 0.16 + 0.32 * (1 - t) + 0.3 * f + stripe
    let color = [186, 151, 114].map((k, ch) => Math.min(255, Math.round((k * light + 0.47 * probe[j + ch]) * (t > 0.8 ? 0.78 : 1))))
    g.addColorStop(i / 72, 'rgb(' + color.join(',') + ')')
  }
  return g
}
function drum(x, y, r, yaw, roll, thickness, fn) {
  c.save()
  c.translate(x, y)
  c.rotate(roll)
  const ux = Math.cos(yaw),
    depth = thickness * Math.sin(yaw),
    rx = r * ux
  const g = metalLight(r, yaw, roll)
  c.beginPath()
  c.ellipse(depth, 0, rx, r, 0, -pi / 2, pi / 2)
  c.ellipse(0, 0, rx, r, 0, pi / 2, 1.5 * pi)
  c.closePath()
  c.fillStyle = g
  c.fill()
  c.save()
  c.clip()
  c.globalCompositeOperation = 'overlay'
  c.drawImage(grainTile, 0, -r, rx + depth, r * 2)
  c.globalCompositeOperation = 'source-over'
  if (r > 35)
    for (let [k, w, color] of [
      [0.95, depth * 0.13, '#1b100ccc'],
      [0.89, 1.3, '#ffeacaab'],
      [0.78, 1.5, '#281308a0'],
      [0.16, 0.86, '#2e1a13ab'],
      [0.12, 1.5, '#fff1c886'],
      [0.045, 3, '#170c0880'],
    ]) {
      c.beginPath()
      c.ellipse(depth * k, 0, rx, r, 0, -pi / 2, pi / 2)
      c.strokeStyle = color
      c.lineWidth = w
      c.stroke()
    }
  c.restore()
  c.scale(ux, 1)
  oval(0, 0, r, r, grad(0, 0, r, metal))
  oval(0, 0, r - 2.2, r - 2.2, '#201910')
  fn(r - 4)
  c.restore()
}
function capFace(r, turn, light) {
  c.save()
  c.beginPath()
  c.arc(0, 0, r, 0, pi * 2)
  c.clip()
  c.rotate(turn)
  c.transform(1.33, 0, -0.084, 1, 0, 0)
  c.translate(-604, -610)
  c.drawImage(src, 0, 0, 1672, 941)
  c.restore()
  c.save()
  c.beginPath()
  c.arc(0, 0, r, 0, pi * 2)
  c.clip()
  const g = c.createConicGradient(-1.73 + light, 0, 0)
  for (let n of [0, 0.5]) {
    for (let [q, col] of [
      [0, '#ffdeb100'],
      [0.048, '#fff5db50'],
      [0.103, '#fff6de00'],
      [0.207, '#1c0b0359'],
      [0.356, '#170a0312'],
      [0.46, '#fff4d611'],
    ])
      g.addColorStop(n + q, col)
  }
  g.addColorStop(1, '#ffdeb100')
  c.fillStyle = g
  c.fillRect(-r, -r, 2 * r, 2 * r)
  const f = c.createRadialGradient(0, 0, r * 0.86, 0, 0, r)
  f.addColorStop(0, '#41271500')
  f.addColorStop(0.94, '#24140724')
  f.addColorStop(1, '#3317079c')
  oval(0, 0, r, r, f)
  c.restore()
}
let woven
function textile() {
  let el = document.createElement('canvas')
  el.width = el.height = 360
  const d = el.getContext('2d'),
    pixels = d.createImageData(360, 360)
  let seed = 471
  for (let i = 0; i < 129600; i++) {
    let x = i % 360,
      y = (i / 360) | 0
    seed = (seed * 16807) % 2147483647
    const k =
      15 +
      2.6 * Math.sin((x + y * 0.47) * 1.78) +
      2 * Math.cos((y - x * 0.44) * 1.86) +
      (seed / 2147483647) * 11 +
      11 * Math.pow(x / 360, 2) -
      11 * (y / 360)
    pixels.data.set([k + 5, k + 1, k * 0.86, 255], 4 * i)
  }
  d.putImageData(pixels, 0, 0)
  return el
}
function mesh(r) {
  oval(0, 0, r, r, grad(0, 0, r, ['#473930', '#191615', '#0b0908']))
  for (let k = 0; k < 4; k++) {
    c.strokeStyle = ['#93765c', '#120e0b', '#39302a', '#13100f'][k]
    c.lineWidth = 3
    c.beginPath()
    c.arc(0, 0, r - 4 - k * 6, 0, 2 * pi)
    c.stroke()
  }
  c.save()
  let rd = r - 26
  c.beginPath()
  c.arc(0, 0, rd, 0, pi * 2)
  c.clip()
  if (!woven) woven = textile()
  c.imageSmoothingQuality = 'medium'
  c.drawImage(woven, -rd, -rd, 2 * rd, 2 * rd)
  let shade = c.createRadialGradient(0, 0, rd * 0.45, 0, 0, rd)
  shade.addColorStop(0, '#10090204')
  shade.addColorStop(0.84, '#08040172')
  shade.addColorStop(1, '#000d')
  oval(0, 0, rd, rd, shade)
  c.restore()
  for (let i = 0; i < 8; i++) {
    c.rotate(pi / 4)
    oval(0, r - 13, 5, 5, '#100e0c')
    oval(0, r - 13, 3.7, 3.7, grad(0, r - 13, 4, metal))
    oval(0, r - 13, 2, 2, '#19130f')
  }
}
/** Safari'de tuvalin kendi bulanıklaştırması (`filter`) yok */
const canFilter = 'filter' in CanvasRenderingContext2D.prototype,
  hazes = {}
function haze(name, w, h) {
  const el = (hazes[name] ??= document.createElement('canvas'))
  if (el.width !== w || el.height !== h) {
    el.width = w
    el.height = h
  }
  const g = el.getContext('2d')
  g.imageSmoothingQuality = 'high'
  return g
}
/**
 * `source`u bulanık çizer. `radius` yüzey pikseliyle; `size`: çizilenin yüzeydeki eni. `filter` yoksa görsel yarıya yarıya küçültülür,
 * küçük yüzeyde iki yönde yayılıp geri büyütülür.
 */
function blurred(d, source, x, y, w, h, radius, size = w) {
  if (canFilter) {
    d.filter = 'blur(' + radius + 'px)'
    d.drawImage(source, x, y, w, h)
    d.filter = 'none'
    return
  }
  const steps = Math.max(0, Math.floor(Math.log2(Math.max(1, radius)))),
    gap = (radius / 2 ** steps) * 0.8
  let from = source,
    sw = 0,
    sh = 0
  for (let n = Math.min(1, steps); n <= steps; n++) {
    sw = Math.max(1, Math.ceil(size / 2 ** n))
    sh = Math.max(1, Math.ceil((size * h) / w / 2 ** n))
    const g = haze('half' + n, sw, sh)
    g.globalCompositeOperation = 'copy'
    g.drawImage(from, 0, 0, sw, sh)
    from = g.canvas
  }
  // Ağırlıkların toplamı 1: üst üste eklenince renk ve saydamlık korunur
  const taps = [-3, -2, -1, 0, 1, 2, 3].map((i) => [i * gap, Math.exp(-((i * 0.8) ** 2) / 2)]),
    sum = taps.reduce((a, [, v]) => a + v, 0)
  for (const across of [1, 0]) {
    const g = haze('spread' + across, sw, sh)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = 1
    g.clearRect(0, 0, sw, sh)
    g.globalCompositeOperation = 'lighter'
    for (const [at, weight] of taps) {
      g.globalAlpha = weight / sum
      g.drawImage(from, across ? at : 0, across ? 0 : at)
    }
    from = g.canvas
  }
  d.drawImage(from, x, y, w, h)
}
let src,
  bg,
  unit,
  ready = false,
  softRoom
function soft() {
  let s = document.createElement('canvas')
  s.width = 1672
  s.height = 941
  blurred(s.getContext('2d'), bg, -16, -9, 1704, 959, 12)
  return s
}
const edges = [$('#edge-left'), $('#edge-right')]
let portrait = false,
  frameH = 941,
  frameW = innerWidth,
  leaf,
  quality = 1
/** Kapak karesinden çıkana kadar ilk sahnenin yazısı çizilmez: görüntü sayfadaki fotoğrafla aynı kalsın */
let atCover = true
function layout() {
  portrait = innerHeight > innerWidth * 1.0
  frameH = portrait ? Math.round(1000 * Math.min(2.35, innerHeight / innerWidth)) : 941
  const logical = portrait ? 1000 : 1672
  // Kare ekrana sığar; basık pencerede kalan eni genişleyen kenarlar doldurur (../edges.ts)
  const fit = portrait
    ? Math.min(innerWidth, (innerHeight * logical) / frameH)
    : Math.min(innerWidth, Math.max((innerHeight * logical) / frameH, innerWidth / 1.11))
  const factor = Math.min(1, (fit * Math.min(lite ? 1.75 : 2, devicePixelRatio || 1)) / logical) * quality
  cv.width = Math.round(logical * factor)
  cv.height = Math.round(frameH * factor)
  stage.style.aspectRatio = logical + '/' + frameH
  stage.style.width = portrait ? '100vw' : ''
  // Son düğme, kapanış cümlesinin (signature) hemen altında: yer ekranın kırpılmasıyla değişir
  const box = stage.getBoundingClientRect(),
    h = ((portrait ? 625 : 544) * 120) / 463,
    below = frameH * (portrait ? 0.395 : 0.48) + (h + (portrait ? 67 : 58)) * 0.5
  frameW = box.width
  enter.style.top = box.top + (box.height * below) / frameH + Math.max(24, innerHeight * 0.045) + 'px'
  if (ready && alive()) draw(pos)
}
addEventListener('resize', layout)
function leaves() {
  const a = document.createElement('canvas')
  a.width = 850
  a.height = 500
  const d = a.getContext('2d')
  if (canFilter) d.filter = 'blur(7px)'
  d.fillStyle = '#190e03'
  for (let i = 0; i < 62; i++) {
    let x = (i * 113) % 850,
      y = 90 + 126 * Math.sin(x / 110) + 83 * Math.cos(i * 3.6)
    d.beginPath()
    d.ellipse(x, y, 12 + (i % 22), 7 + (i % 6), -0.85 + Math.sin(i * 1.22), 0, 2 * pi)
    d.fill()
  }
  if (canFilter) return a
  const b = document.createElement('canvas')
  b.width = 850
  b.height = 500
  blurred(b.getContext('2d'), a, 0, 0, 850, 500, 7)
  return b
}
function shadePart(shape, x, y, w, h, a) {
  c.save()
  c.clip(shape)
  shadow(x, y, w, h, a)
  c.restore()
}
/** Dikey ekranda üstte, tek satırda ortalı */
function topTitle(word, opacity) {
  c.save()
  c.globalAlpha = opacity
  let g = c.createLinearGradient(0, 0, 0, frameH * 0.39)
  g.addColorStop(0, '#0f09059e')
  g.addColorStop(0.65, '#170d0775')
  g.addColorStop(1, '#180f0800')
  c.fillStyle = g
  c.fillRect(0, 0, 1000, frameH * 0.4)
  c.fillStyle = '#fff9ef'
  c.letterSpacing = '-3px'
  const y = frameH * 0.232 + 22 * (1 - opacity),
    light = 'italic 300 100px ' + FONT,
    strong = '600 96px ' + FONT
  c.font = light
  const b = c.measureText(word).width
  c.font = strong
  const a = c.measureText('Senin').width,
    x = (1000 - a - b - 26) / 2
  c.fillText('Senin', x, y)
  c.font = light
  c.fillText(word, x + a + 26, y)
  c.restore()
}
/** Yatay ekranda solda, iki satır */
function sideTitle(word, opacity) {
  c.save()
  c.globalAlpha = opacity
  let shade = c.createLinearGradient(0, 0, 740, 0)
  shade.addColorStop(0, 'rgba(14,10,6,.72)')
  shade.addColorStop(0.54, 'rgba(19,12,7,.52)')
  shade.addColorStop(1, 'rgba(15,9,4,0)')
  c.fillStyle = shade
  c.fillRect(0, 0, 740, 941)
  c.fillStyle = '#fff8ea'
  c.letterSpacing = '-4px'
  c.font = '600 99px ' + FONT
  c.fillText('Senin', 112, 437 + (1 - opacity) * 21)
  c.font = 'italic 300 108px ' + FONT
  c.fillText(word, 108, 546 + (1 - opacity) * 34)
  c.restore()
}
const duration = 11.5
// Her satır gösterim saniyesi, kaynak saniyesi ve yerel hızdır.
const cuts = [
  [0, 0, 1.35],
  [0.74, 1.02, 1.14],
  [1.47, 1.67, 1.04],
  [2.06, 2.46, 1.5],
  [2.49, 3.16, 1.65],
  [2.98, 3.958, 1.42],
  [3.72, 5, 0.96],
  [4.43, 5.46, 0.93],
  [4.91, 6.04, 1.1],
  [151 / 30, 6.17, 1],
  [5.17, 6.31, 1.14],
  [5.73, 7.28, 1.72],
  [6.05, 7.805, 0.92],
  [6.78, 8.105, 0.61],
  [7.3, 8.8, 1.17],
  [7.48, 8.99, 1.02],
  [7.7, 9.24, 1.33],
  [8.19, 10.07, 1.62],
  [9.19, 11.55, 0.91],
  [9.94, 11.95, 0.8],
  [10.48, 12.61, 1],
  [11.5, 13.5, 0.84],
]
function motionAt(t) {
  if (t <= 0) return 0
  if (t >= duration) return 13.5
  const i = cuts.findIndex((v) => v[0] >= t)
  const [x, y, d] = cuts[i - 1],
    [a, b, e] = cuts[i],
    h = a - x,
    u = (t - x) / h
  return y + (b - y) * u * u * (3 - 2 * u) + h * u * (1 - u) * (d * (1 - u) - e * u)
}

function beats(time, points) {
  for (let i = 1; i < points.length; i++) {
    let [t1, v1] = points[i - 1],
      [t2, v2] = points[i]
    if (time <= t2) return v1 + (v2 - v1) * clamp((time - t1) / (t2 - t1))
  }
  return points.at(-1)[1]
}
const opening = [
  [0, 0.287],
  [0.18, 0.337],
  [0.59, 0.562],
  [0.97, 0.77],
  [1.38, 0.946],
  [1.67, 1],
]
const middle = [
  [1.67, 0],
  [2.02, 0.185],
  [2.628, 0.514],
  [3.16, 0.835],
  [3.88, 1],
]
const closing = [
  [3.16, 0],
  [3.958, 0.33],
  [4.04, 0.389],
  [4.46, 0.591],
  [4.8, 0.756],
  [5.18, 0.925],
  [5.8, 1],
]
const lite = matchMedia('(max-width: 760px), (pointer:coarse) and (max-width:1050px)').matches
const stage = $('main'),
  hint = $('#hint'),
  line = $('#line'),
  enter = $('#enter')
/** Filmi taşıyan site penceresi (../intro-film.tsx) */
const dialog = frameElement?.parentElement
let state = 'loading',
  watchdog
/** Hiç görsel inmeden geçebilecek en uzun süre (ms); her inen görsel süreyi yeniler */
const STALL = 20000

function tell(type) {
  parent.postMessage({ type: 'tanitim:' + type }, location.origin)
}
function leave(reason) {
  if (state === 'done') return
  clearTimeout(watchdog)
  ready = false
  cancelAnimationFrame(raf)
  raf = 0
  state = 'done'
  tell(reason)
}
function fail() {
  leave('error')
}
function progressTimer() {
  clearTimeout(watchdog)
  watchdog = setTimeout(fail, STALL)
}
function alive() {
  return state !== 'done'
}
function paint(d, pic, sx, sy, sw, sh, x, y, w, h) {
  const k = pic.naturalWidth / pic.baseWidth,
    l = pic.naturalHeight / pic.baseHeight
  d.drawImage(pic, sx * k, sy * l, sw * k, sh * l, x, y, w, h)
}
function seat(p, start, lock, bounce) {
  const q = (p - start) / (lock - start)
  if (q <= 0) return 1
  if (q < 1) {
    const impact = bounce >= 0.08 ? 1.53 : bounce >= 0.016 ? 0.63 : bounce <= 0.005 ? 0.19 : 0.37
    return (1 - q) * (1 + q + (impact - 2) * q * q)
  }
  const f = (p - lock) / (bounce <= 0.005 ? 0.042 : bounce >= 0.016 ? 0.077 : 0.059)
  return f >= 1 ? 0 : -bounce * Math.sin(f * pi * 2) * Math.exp(-(bounce <= 0.005 ? 4.65 : 3.8) * f) * (1 - f)
}
function pressure(t, d = 0.044) {
  let a = t / d
  return a < 0 || a > 1 ? 0 : Math.sin(a * pi) * Math.exp(-1.8 * a)
}
const shell = path(
  'M740 438 C740 364 775 313 806 274 L851 174 L873 165 L864 232 Q988 173 1105 231 L1111 162 L1135 171 Q1146 232 1172 302 Q1212 351 1220 408 L1222 474 Q1210 553 1157 605 L1124 721 L1101 729 L1095 654 Q987 710 854 654 L856 728 L837 719 L793 595 Q735 531 740 438Z',
)
const leatherTop = path('M870 190 Q893 95 923 79 L1128 69 C1186 58 1210 205 1218 373 L1192 277 Q1164 167 1112 157 L1104 205 L877 203Z')
const leatherFoot = path(
  'M854 692 Q935 674 1096 688 L1112 787 Q1122 874 1163 784 L1194 691 L1223 541 C1214 750 1175 858 1124 863 L916 859 Q873 859 867 796Z',
)
function stroke(x, y, r, color, w = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, pi * 2)
  c.lineWidth = w
  c.strokeStyle = color
  c.stroke()
}
function ringGold(r) {
  let k = c.createLinearGradient(-r, -r * 0.5, r, 0.7 * r)
  ;['#352110', '#f4d8ab', '#8e5627', '#fff5cc', '#795125', '#dfac67', '#52351a'].forEach((t, i) => k.addColorStop(i / 6, t))
  return k
}
function strap() {
  c.save()
  const shade = grad(0, 470, 393, ['#311a0d', '#80522c', '#412410', '#241108', '#794222', '#42200f', '#1c0e07'])
  let loop = path('M1110 78 C1260 58 1274 850 1120 856 L1093 698 Q1184 430 1095 200Z')
  c.fillStyle = shade
  c.fill(loop)
  c.save()
  c.clip(loop)
  c.globalCompositeOperation = 'source-over'
  c.globalAlpha = 0.37
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 4; j++) {
      c.save()
      c.translate(1090 + 44 * (j + (j % 2)), 67 + 102 * (i + (i % 2)))
      c.scale(j % 2 ? -1 : 1, i % 2 ? -1 : 1)
      paint(c, src, 1141, 676, 15, 26, 0, 0, 44.2, 102.3)
      c.restore()
    }
  c.restore()
  if (!probe) probeRoom()
  c.save()
  c.clip(loop)
  c.globalCompositeOperation = 'overlay'
  for (let y = 60; y < 860; y += 256) c.drawImage(grainTile, 1084, y)
  c.restore()
  c.strokeStyle = '#d4a6748a'
  c.lineWidth = 3.5
  c.setLineDash([10, 10])
  c.stroke(path('M1138 115 C1242 187 1224 793 1124 827'))
  c.setLineDash([])
  clip(leatherTop)
  clip(leatherFoot)
  for (let y of [201, 693]) {
    c.fillStyle = grad(0, y, 5, metal)
    c.fillRect(863, y - 4, 240, 8)
  }
  c.restore()
}
function works(p) {
  const rot = p * 5.1
  for (let [x, y, r, , t] of [
    [1073, 350, 61, 40, rot],
    [1124, 429, 33, 22, (-rot * 40) / 22],
  ]) {
    c.save()
    c.translate(x, y)
    c.beginPath()
    c.arc(0, 0, r + 1, 0, 2 * pi)
    c.clip()
    c.save()
    c.rotate(t)
    c.drawImage(src, -x, -y, 1672, 941)
    c.restore()
    let sheen = c.createConicGradient(0.27 + p, 0, 0)
    for (let i = 0; i < 5; i++) {
      sheen.addColorStop(i * 0.25, '#3823103d')
      if (i < 4) sheen.addColorStop(i * 0.25 + 0.125, '#fff5da55')
    }
    oval(0, 0, r - 6, r - 6, sheen)
    arcLight(0, 0, r - 7, -1.9 + 1.9 * p, 0.72, 0.62)
    c.beginPath()
    c.arc(0, 0, r > 40 ? 18 : 15.5, 0, 2 * pi)
    c.clip()
    c.drawImage(src, -x, -y, 1672, 941)
    c.restore()
  }
  c.save()
  c.translate(979, 562)
  c.beginPath()
  c.arc(0, 0, 73, 0, pi * 2)
  c.clip()
  const phi = Math.sin(2 * pi * 12 * p) * 1.24
  c.save()
  c.rotate(phi)
  for (let i = 0; i < 8; i++) {
    c.save()
    c.rotate((pi * i) / 4)
    c.beginPath()
    c.moveTo(0, 0)
    c.arc(0, 0, 78, -pi * 0.63, -pi * 0.37)
    c.closePath()
    c.clip()
    c.drawImage(src, -979, -562, 1672, 941)
    c.restore()
  }
  c.restore()
  let hue = c.createConicGradient(0.26, 0, 0)
  ;['#482d1770', '#ffffd342', '#170c0570', '#fedc9525', '#482d1770'].forEach((v, i) => hue.addColorStop(i / 4, v))
  oval(0, 0, 74, 74, hue)
  arcLight(0, 0, 70, -0.87 + phi * 0.2, 0.48, 0.71)
  c.save()
  c.clip(path('M-90 21 Q-53 0 -30 -7 Q-23 -34 1 -32 Q25 -31 31 -13 L88 10 L88 35 L30 12 Q20 34 -4 31 Q-23 29 -30 11 L-87 38Z'))
  c.drawImage(src, -979, -562, 1672, 941)
  c.restore()
  c.restore()
}
function mark(r) {
  const edge = ringGold(r)
  c.save()
  for (let i = 0; i < 60; i++) {
    c.fillStyle = i % 5 === 0 ? '#ddc094' : '#c5a77ecc'
    c.fillRect(-0.61, -r + 6, 1.22, 4)
    if (i % 5 === 0) {
      for (let col of i ? [0] : [-4, 4]) {
        c.fillStyle = '#0e0908'
        c.fillRect(col - 4, -r + 17, 7, 32)
        c.fillStyle = edge
        c.fillRect(col - 2.6, -r + 14, 5.2, 32)
        c.fillStyle = '#ffebbf'
        c.fillRect(col - 2.6, -r + 14, 1.35, 31)
      }
    }
    c.rotate(pi / 30)
  }
  c.restore()
}
function dialFace(r, t) {
  c.save()
  c.beginPath()
  c.arc(0, 0, r, 0, pi * 2)
  c.clip()
  paint(c, unit, 35, 30, 1176, 1176, -r, -r, 2 * r, 2 * r)
  let sheen = c.createConicGradient(0.16 + 1.6 * t, 0, 0)
  for (let a of [0, 0.5]) {
    sheen.addColorStop(a, '#fff1d300')
    sheen.addColorStop(a + 0.123, '#f9d49633')
    sheen.addColorStop(a + 0.24, '#fff1d300')
    sheen.addColorStop(a + 0.41, '#0903014f')
  }
  sheen.addColorStop(1, '#fff1d300')
  oval(0, 0, r, r, sheen)
  mark(r)
  oval(0, 0, 9, 9, ringGold(11))
  oval(0, 0, 5, 5, '#241911')
  c.restore()
}
function pointer(x, y, angle, len, w, k, n) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  const tail = n === 2 ? 34 : 0
  let profile = path(
    'M0 -' + len + ' L' + w + ' ' + (-len + 25) + ' L' + w * 0.78 + ' ' + tail + ' H-' + w * 0.78 + ' L-' + w + ' ' + (-len + 25) + ' Z',
  )
  c.save()
  c.translate(-2.6 * (1 - k), 3.8 * (1 - k))
  c.fillStyle = '#0008'
  c.fill(profile)
  c.restore()
  c.save()
  c.clip(profile)
  let g = grad(0, -len / 2, len * 0.64, ['#fff6cb', '#bc8849', '#ffe9af', '#986730', '#ffefc9'])
  c.fillStyle = g
  c.fillRect(-w, -len, w * 2, len + tail)
  c.fillStyle = grad(0, -len / 2, len * 0.64, ['#724326', '#e2b879', '#845227', '#ba8c49', '#8b6135'])
  c.fillRect(0, -len, w, len + tail)
  c.fillStyle = '#fffad9'
  c.fillRect(-0.52, -len, 1, len + tail)
  c.restore()
  if (n === 2) stroke(0, tail, 3.4, ringGold(4), 2)
  oval(0, 0, 12 - n, 12 - n, ringGold(11))
  oval(0, 0, 6, 6, '#291409')
  if (n === 2 && k < 0.07) {
    c.globalAlpha = ease(1 - k / 0.07)
    oval(0, 0, 5.2, 5.2, grad(0, 0, 5, ['#fff0c7', '#daa969', '#5d3513']))
    stroke(0, 0, 8, '#6c411f', 0.8)
  }
  c.restore()
}
let strapCache = []
function hideStrap(z) {
  const j = Math.min(6, Math.round(z * 6))
  if (!j) return strap()
  if (!strapCache[j]) {
    let a = document.createElement('canvas')
    a.width = 466
    a.height = 880
    let d = a.getContext('2d'),
      prev = c
    c = d
    try {
      c.translate(-807, -25)
      strap()
    } finally {
      c = prev
    }
    let b = document.createElement('canvas')
    b.width = a.width
    b.height = a.height
    blurred(b.getContext('2d'), a, 0, 0, a.width, a.height, j * 0.82)
    strapCache[j] = b
  }
  c.drawImage(strapCache[j], 807, 25)
}
function arcLight(x, y, r, t, extent, power) {
  c.save()
  c.translate(x, y)
  c.rotate(t)
  let g = c.createLinearGradient(0, -r * extent, 0, r * extent)
  for (let [i, a] of [
    [0, 0],
    [0.4, 0.5],
    [0.5, 1],
    [0.58, 0.64],
    [1, 0],
  ])
    g.addColorStop(i, 'rgba(255,243,207,' + power * a + ')')
  c.strokeStyle = g
  c.beginPath()
  c.arc(0, 0, r, -extent, extent)
  c.lineWidth = 2.1
  c.stroke()
  c.restore()
}
function crystal(x, y, k, p) {
  c.save()
  c.translate(x, y)
  c.rotate(-0.22 * k)
  c.scale(0.979 - 0.46 * k, 1)
  const roll = ease((p - 0.724) / 0.26),
    a = -0.92 + 0.72 * k + 0.38 * roll
  const rim = grad(0, 0, 211, ['#e3d9ba', '#fff6d3', '#785438', '#36221b', '#c0925e', '#56381e', '#ffebbb'])
  stroke(9 * k, 0, 210, rim, 4 + 6 * k)
  stroke(0, 0, 207, '#20130dac', 3)
  stroke(0, 0, 211, rim, 3.6)
  c.beginPath()
  c.arc(0, 0, 206, 0, 2 * pi)
  c.clip()
  const m = c.getTransform().inverse()
  c.save()
  c.scale(1.013 + 0.035 * k, 1.013 + 0.016 * k)
  c.translate(14 * k, 2 * k)
  c.transform(m.a, m.b, m.c, m.d, m.e, m.f)
  c.drawImage(c.canvas, 0, 0)
  c.restore()
  let glass = c.createRadialGradient(-4, 7, 100, 0, 0, 206)
  for (let [i, v] of [
    [0, '#07131c02'],
    [0.77, '#2733420c'],
    [0.89, '#20334331'],
    [0.962, '#dce8fc50'],
    [1, '#090606ad'],
  ])
    glass.addColorStop(i, v)
  oval(0, 0, 209, 209, glass)
  c.save()
  c.rotate(a)
  c.globalCompositeOperation = 'screen'
  const u = 340 - 535 * roll + 145 * k
  c.globalAlpha = 0.08 + 0.17 * k
  c.drawImage((softRoom ||= soft()), 1160, 0, 500, 510, -373 + u * 0.24, -277, 650, 515)
  c.globalAlpha = 1
  let shine = c.createLinearGradient(u - 144, 0, u + 144, 0)
  for (let [i, v] of [
    [0, 0],
    [0.17, 0.015],
    [0.31, 0.13],
    [0.45, 0.087],
    [0.48, 0.025],
    [0.53, 0.018],
    [0.57, 0.08],
    [0.72, 0.11],
    [0.88, 0.012],
    [1, 0],
  ])
    shine.addColorStop(i, 'rgba(255,240,201,' + v * (1 + 0.8 * k) + ')')
  c.fillStyle = shine
  c.fillRect(-210, -210, 420, 420)
  c.restore()
  arcLight(0, 0, 203, -1.8 + roll * 0.95, 0.59, 0.76)
  arcLight(0, 0, 204, 2.95 - 0.25 * k, 0.38, 0.4)
  c.restore()
}
const knob = path('M1221 411L1226 400L1249 400Q1269 435 1251 478L1226 478L1221 465Z')
function watch(p, t, insideDial = false) {
  if (!ready) return
  p = Math.round(p * 100000) / 100000
  const phase = (a, b) => ease((p - a) / (b - a)),
    remaining = (a, b) => 1 - phase(a, b)
  const macro = remaining(0.013, 0.33),
    move = phase(0.394, 0.819),
    detail = 0.23 * phase(0.36, 0.591) * remaining(0.62, 0.83)
  const dk = seat(p, 0.332, 0.554, 0.007),
    ck = seat(p, 0.561, 0.815, 0.004),
    sk = seat(p, 0.51, 0.925, 0.008),
    nk = seat(p, 0.293, 0.456, 0.018)
  const glide = Math.sin(pi * p),
    tilt = Math.sin(pi * dk),
    glaze = Math.sin(pi * ck)
  orbit = 0.84 * macro - 0.62 * move - 0.23 * detail
  if (!insideDial) {
    c.save()
    c.translate(portrait ? 500 : 836 + 43 * macro + 16 * move - 52 * detail, frameH / 2)
    let rs = (portrait ? (frameH / 941) * 1.04 : 1.066) + macro * 0.24 + detail * 0.13
    c.scale(rs, rs)
    c.drawImage(bg, -836, -471, 1672, 941)
    c.globalAlpha = 0.84 * macro + 0.92 * detail + 0.12 * move * (1 - detail)
    c.drawImage((softRoom ||= soft()), -836, -471, 1672, 941)
    c.restore()
  }
  const fit = Math.min(1, frameH / 1700),
    s = portrait ? (0.7 + 0.475 * move + 0.59 * detail) * fit + 2.53 * macro : 0.925 + 2.29 * macro - 0.01 * move + 0.71 * detail
  c.save()
  const flight = 1 - ease(p / 0.322),
    dive = portrait ? 0.7 * fit : 0.925
  const lens = dive * Math.pow(bridge(0.835).zoom / dive, flight)
  const scale = p < 0.33 ? lens : s
  const axis = portrait ? 500 : 836
  const dock = portrait ? 526 - 66 * move + 27 * detail : 976 + 97 * move - 206 * detail
  c.translate(
    axis + (dock - axis) * (1 - flight) - Math.sin(pi * flight) * 58,
    frameH * (0.5 + ((portrait ? 0.477 + 0.098 * move - 0.056 * detail : 0.488) - 0.5) * (1 - flight)) +
      19 * detail +
      Math.sin(pi * flight) * 29,
  )
  c.scale(scale, scale)
  c.rotate(-0.069 * Math.sin(pi * flight) + 0.048 * detail - 0.018 * glide)
  c.translate(-980, -443)
  let sx = (portrait ? 276 : 397) * sk,
    sy = (portrait ? 191 : -8) * sk - 48 * Math.sin(pi * sk) + 4 * pressure(p - 0.925)
  let dx = 980 - (portrait ? 302 : 448) * dk - 28 * tilt,
    dy = 443 - (portrait ? 505 : 37) * dk - 64 * tilt
  let gx = 980 - (portrait ? 293 : 793) * ck - 23 * glaze,
    gy = 443 + (portrait ? 510 : 37) * ck + 76 * glaze
  if (!insideDial) {
    shadow(846 + sx, 864 + sy * 0.38, 472, 39 + 31 * sk, 0.66 - 0.19 * sk)
    shadow(1005 + sx, 861 + sy * 0.45, 169 + 57 * sk, 13 + 22 * sk, 0.94 - 0.65 * sk)
    shadow(846, 850, 367, 52, 0.49 * sk)
    shadow(dx - 124, 834, 234, 33, 0.29 * dk)
    shadow(gx - 90, 842, 176, 25, 0.18 * ck)
    local(980, 443, sx, sy, 0.024 * sk - 0.066 * Math.sin(pi * sk), 1 - 0.052 * sk, () => hideStrap(detail * sk + 0.21 * macro))
    c.fillStyle = grad(0, 440, 6, metal)
    c.fillRect(1208, 434, 25 + nk * 93, 12)
    local(1240, 440, nk * 93, 0, 0, 1, () => clip(knob))
    clip(shell)
    if (p > 0.902) {
      c.save()
      c.globalAlpha = phase(0.902, 0.945)
      clip(
        path(
          'M857 201 Q889 78 934 76 L1130 70 C1205 67 1219 340 1226 425 L1230 480 C1228 706 1185 859 1126 861 L915 858 Q877 856 853 691 L832 631 L973 418Z',
        ),
      )
      c.restore()
    }
    if (dk > 0.001) works(p)
    arcLight(980, 442, 218, -1.38 + 0.98 * move - 0.51 * detail, 0.46, 0.82)
    arcLight(980, 442, 222, 2.2 + 0.7 * glide, 0.31, 0.55)
    c.save()
    c.clip(shell)
    shadow(dx - 36 * dk, dy + 18 + 45 * dk, 245 - 35 * dk, 243, 0.87)
    c.restore()
  }
  drum(dx, dy, 210, 0.185 + 0.81 * dk + 0.064 * tilt, -0.115 * dk + 0.16 * tilt, 16, (r) => dialFace(r, dk + 0.084 * detail))
  for (let [n, a, b, l, w, ang] of [
    [0, 0.425, 0.614, 126, 6, 5.32],
    [1, 0.494, 0.667, 176, 4.5, 1.01],
    [2, 0.548, 0.724, 193, 1.28, 3.77],
  ]) {
    let k = seat(p, a, b, 0.005),
      offset = portrait ? [-66, 100, -148][n] : [-582, -635, -583][n]
    let bow = Math.sin(pi * k),
      x = 980 + k * offset + bow * [42, -27, 49][n],
      y = 443 + k * (portrait ? [-256, -354, 296][n] : [-144, 50, 246][n]) + bow * [-62, 69, 89][n]
    let angle =
      ang -
      [0.23, 0.84, 2.38][n] * k +
      bow * [-0.32, 0.42, -0.11][n] +
      (n === 2 ? 0.24 * phase(0.724, 1) + 3.87 * ease((filmTime - 5.54) / 0.69) + 0.13 * ease((filmTime - 6.105) / 0.145) : 0)
    c.save()
    c.translate(x - 5 - 13 * k, y + 5 + 26 * k)
    c.rotate(angle)
    shadow(0, -l * 0.47, w * 2.5 + 9 * k, l * 0.74, 0.44 * (1 - k))
    c.restore()
    pointer(x, y, angle, l, w, k, n)
  }
  crystal(gx, gy, ck, p)
  c.restore()
  const copy = ease((filmTime - 4.715) / 0.285) * (1 - ease((filmTime - 5.46) / 0.21))
  if (copy > 0) (portrait ? topTitle : sideTitle)('zamanın.', copy)
}
function phones(p, t) {
  if (!ready) return
  const phase = (a, b) => ease((p - a) / (b - a)),
    remaining = (a, b) => 1 - phase(a, b)
  const macro = remaining(-0.046, 0.323),
    move = phase(0.34, 0.8),
    land = phase(0.76, 0.962)
  const float = 1 - land,
    head = seat(p, 0.467, 0.822, 0.009),
    lid = seat(p, 0.41, 0.733, 0.006),
    coil = seat(p, 0.337, 0.64, 0.007),
    far = seat(p, 0.296, 0.562, 0.006),
    pad = seat(p, 0.398, 0.713, 0.016)
  const airLift = seat(p, 0.79, 0.943, 0.052),
    load = pressure(p - 0.943, 0.056)
  orbit = 0.78 * macro - 0.61 * move + 0.12 * float
  const drift = Math.sin(p * pi * 1.48) * float

  c.save()
  c.translate(portrait ? 500 + 50 * macro : 836 + 82 * macro + 33 * move, frameH / 2 - 25 * macro)
  const roomScale = (portrait ? (frameH / 941) * 1.07 : 1.065) + macro * 0.21
  c.scale(roomScale * (1 + 0.23 * ease(t / 0.72)), roomScale * (1 + 0.23 * ease(t / 0.72)))
  c.drawImage(bg, -836, -471, 1672, 941)
  if (macro > 0.001) {
    c.globalAlpha = 0.89 * macro
    c.drawImage((softRoom ||= soft()), -836, -471, 1672, 941)
  }
  c.globalAlpha = 0.155
  c.drawImage((leaf ||= leaves()), -900 + 88 * p, -560 + 28 * Math.sin(p * 5), 1790, 1050)
  c.restore()
  const scale = portrait ? (0.584 + 0.463 * move + 1.08 * macro) * Math.min(1, frameH / 1460) : 0.921 + 1.27 * macro - 0.015 * move
  const mobileY = frameH * 0.515 + (frameH * 0.299 - 350 * scale) * move
  c.save()
  if (t > 0) action(t)
  else {
    c.translate(portrait ? 500 - 28 * move : 836 + 219 * move, portrait ? mobileY : 476 + 9 * move)
    c.scale(scale, scale)
    c.translate(-836 + 320 * macro, -471 - 72 * macro)
  }
  c.save()
  if (portrait) c.translate(0, (frameH * 0.814 - mobileY) / scale - 346)
  shadow(826, 817, 600, 87, 0.52 - 0.24 * float)
  shadow(686, 825, 178, 14, 0.88 * land)
  shadow(1046, 811, 133, 12, 0.84 * land)
  for (let [x, y, h, u] of [
    [707, 829, 233, pad * 134],
    [1063, 806, 173, far * 95],
    [1130, 810, 151, far * 305],
    [625, 823, 180, -lid * 402 - 245 * macro],
    [644, 817, 154, -coil * 116],
  ]) {
    let lift = Math.max(0, airLift) * 64 + Math.abs(u) * 0.08
    shadow(x + u - lift * 0.53, y, h + lift * 0.98, 14 + lift * 0.56, 0.72 / (1 + lift * 0.04))
    shadow(x + u - lift * 1.02 - 47, y - 4, h * 1.34, 34 + lift * 0.5, 0.48 / (1 + 0.014 * lift))
  }
  c.restore()
  c.save()
  c.translate(drift * 9, 825 - airLift * 53)
  c.scale(1 + 0.005 * load, 1 - 0.016 * load)
  c.rotate(-0.012 * float + 0.004 * load)
  c.translate(0, -825)
  local(
    847,
    267,
    28 * macro,
    -40 * head - 61 * macro - (portrait ? 148 * head + 260 * macro : 0),
    0.018 * drift,
    1 - 0.137 * head + 0.012 * pressure(p - 0.822),
    () => {
      c.save()
      c.translate(545, 413)
      c.rotate(-0.22)
      c.fillStyle = grad(0, 7, 14, metal)
      c.beginPath()
      c.roundRect(-12, -11, 24, 34, 5)
      c.fill()
      c.restore()
      c.save()
      c.translate(1153, 384)
      c.rotate(-0.49)
      c.fillStyle = grad(0, 9, 22, ['#402717', '#937154', '#bea283', '#5a3b24', '#271b10'])
      c.beginPath()
      c.roundRect(-49, -21, 89, 39, 9)
      c.fill()
      c.fillStyle = grad(0, 23, 24, metal)
      c.beginPath()
      c.roundRect(-8, 1, 24, 52, 4)
      c.fill()
      c.restore()
      clip(band)
      {
        c.globalAlpha = 1
        drum(1182, 418, 21, 0.49, -0.23, 16, (r) => {
          oval(0, 0, r, r, grad(0, 0, r, metal))
          oval(0, 0, r - 3, r - 3, grad(0, 0, r, ['#866246', '#ccb28f', '#967151', '#583c26']))
          oval(0, 0, 3, 3, '#402a1f')
        })
        c.globalAlpha = 1
      }
    },
  )
  local(1138, 595, 303 * far + 54 * macro, -37 * far - (portrait ? 112 * far : 0), 0.11 * far, 1 - 0.052 * far, () => {
    drum(1095, 600, 199, 0.8 + 0.15 * far, 0.37, 65, (r) => mesh(r))
    c.save()
    c.globalAlpha = 1 - ease(far * 18)
    c.clip(path('M1188 429 Q1231 453 1250 484 C1307 562 1291 655 1228 741 Q1172 806 1097 806 L1046 786 Q1232 598 1188 429Z'))
    c.drawImage(src, 0, 0, 1672, 941)
    c.restore()
  })
  local(1060, 600, 94 * far + 38 * macro, 24 * far, 0.055 * far, 1 - 0.016 * pressure(p - 0.562), () => {
    clip(right)
    shadePart(right, 944, 641, 132, 263, 0.53 * (1 - pad))
  })
  local(685, 590, 157 * pad + 175 * macro, 6 * pad, -0.069 * pad, 1 - 0.012 * pressure(p - 0.713), () => {
    clip(left)
    shadePart(left, 686, 617, 226, 254, 0.63 * (1 - coil))
    drum(619, 610, 195, 0.77 + 0.063 * pad, -0.15, 38, (r) => mesh(r))
    shadePart(left, 600 - 207 * coil, 610, 215, 213, 0.62 * phase(0.4, 0.62))
  })
  drum(
    615 - 114 * coil,
    610 - 11 * coil + (portrait ? 55 * coil - 64 * macro : 0),
    184 + 6 * macro,
    0.789 + 0.21 * coil - 0.634 * macro,
    -0.152 + 0.1 * coil,
    42,
    (r) => {
      c.save()
      c.beginPath()
      c.arc(0, 0, r, 0, pi * 2)
      c.clip()
      c.rotate(0.29 * coil + 0.26 * macro + 0.063 * drift)
      paint(c, unit, 32, 23, 1170, 1188, -r, -r, 2 * r, 2 * r)
      c.rotate(-macro * 1.83 - 0.46 * coil)
      let l = c.createLinearGradient(-r, -r, r, r)
      l.addColorStop(0.03, '#ffe8bc00')
      l.addColorStop(0.34, '#fff1d128')
      l.addColorStop(0.47, '#ffeec400')
      l.addColorStop(0.95, '#08040053')
      c.fillStyle = l
      c.fillRect(-r, -r, r * 2, r * 2)
      c.restore()
    },
  )
  const yaw = 0.716 + 0.275 * lid + 0.13 * Math.sin(pi * lid) + 0.038 * drift
  const cx = 604 - 405 * lid - 276 * macro,
    cy = 611 + 31 * lid + 36 * macro + (portrait ? 148 * lid : 0)
  if (!t)
    drum(cx, cy, 204 + 3 * lid, yaw, -0.081 + 0.11 * lid - 0.043 * drift, 51, (r) =>
      capFace(r, 0.19 * lid - 0.06 * drift, 0.21 + 1.42 * lid + 0.24 * drift),
    )

  c.restore()
  c.restore()
  if (t > 0) {
    if (t > 0.184) aperture(t)
    lift(t)
  }
  const copy = ease((filmTime - 0.73) / 0.29) * (1 - ease((filmTime - 1.67) / 0.32))
  if (copy > 0 && !atCover) (portrait ? topTitle : sideTitle)('ritmin.', copy)
}
function bridge(t) {
  const open = ease((t - 0.185) / 0.519),
    turn = ease((t - 0.055) / 0.479)
  const ride = ease((t - 0.04) / 0.766),
    push = ease((t - 0.325) / 0.535)
  const z0 = portrait ? 1.047 * Math.min(1, frameH / 1460) : 0.906
  const xt = portrait ? 500 : 836,
    yt = frameH * 0.5
  const x0 = portrait ? 472 - 232 * z0 : 1055 - 232 * z0
  const y0 = portrait ? 0.814 * frameH - 210 * z0 : 485 + 140 * z0
  const x = x0 + (xt - x0) * ride + (portrait ? 61 : 123) * Math.sin(ride * pi)
  const y = y0 + (yt - y0) * ride - 48 * Math.sin(ride * pi)
  const frame = Math.hypot(portrait ? 1000 : 1672, frameH) / 385
  const zoom = z0 + 0.57 * turn + (frame - z0 - 0.57) * push
  const yaw = 0.716 * (1 - ride),
    roll = -0.081 - 0.092 * Math.sin(ride * pi) + 0.081 * ride
  return { open, turn, ride, push, zoom, x, y, yaw, roll }
}
function aperture(t) {
  const { open, turn, zoom, x, y, yaw, roll } = bridge(t)
  const finish = ease((t - 0.835) / 0.165),
    z = zoom + ((portrait ? 0.7 * Math.min(1, frameH / 1700) + 2.53 : 3.215) - zoom) * finish
  c.save()
  c.translate(x, y)
  c.scale(z, z)
  c.rotate(roll)
  c.scale(Math.cos(yaw), 1)
  c.save()
  c.beginPath()
  c.arc(0, 0, 198, 0, 2 * pi)
  c.clip()
  mechanism(t)
  c.restore()
  if (t < 0.839) {
    const depth = 1 - ease((t - 0.55) / 0.26)
    let edge = c.createRadialGradient(0, 0, 92, 0, 0, 198)
    edge.addColorStop(0, '#0d050000')
    edge.addColorStop(0.72, '#17090018')
    edge.addColorStop(1, '#0d0401e8')
    c.globalAlpha = depth
    oval(0, 0, 198, 198, edge)
    const shade = c.createLinearGradient(-190 - 450 * open, -65, 235 - 450 * open, 55)
    shade.addColorStop(0, '#100803fc')
    shade.addColorStop(0.75, '#1c0e07ba')
    shade.addColorStop(1, '#23130600')
    oval(0, 0, 198, 198, shade)
    stroke(0, 0, 199, ringGold(190), 7)
    stroke(0, 0, 202, '#291307', 2)
    arcLight(0, 0, 195, -1.8 + 1.6 * turn, 0.57, 0.89)
  }
  c.restore()
}
function mechanism(t) {
  const enter = 0
  c.save()
  let z = portrait ? 0.7 * Math.min(1, frameH / 1700) + 2.53 : 3.215
  c.translate((portrait ? -30 / z - 97 : 6 / z - 99) * enter, (82 - (frameH * 0.012) / z) * enter)
  c.rotate(-0.094 * enter)
  c.translate(-980, -443)
  let saved = src
  src = frames[4]
  clip(shell)
  works((t - 0.835) * 0.85)
  src = saved
  c.restore()
}
function action(t) {
  const { zoom, x, y, yaw, roll } = bridge(t)
  c.translate(x, y)
  c.scale(zoom, zoom)
  c.rotate(roll + 0.081)
  c.scale(Math.cos(yaw) / Math.cos(0.716), 1)
  c.translate(-604, -611)
}
function lift(t) {
  const { open, turn, zoom, x, y, yaw, roll } = bridge(t)
  if (open >= 1) return
  c.save()
  c.translate(x, y)
  c.scale(zoom, zoom)
  c.translate(-open * 775, -68 * Math.sin(open * pi) + 55 * open)
  c.scale(1 + 0.28 * open, 1 + 0.28 * open)
  drum(0, 0, 204, yaw + 0.78 * Math.sin(open * pi * 0.64), roll - 0.16 * open, 51, (r) => {
    capFace(r, -turn * 0.52, 0.21 + turn * 2.36)
    let g = c.createLinearGradient(-r, 0, r, 0)
    let f = -1.1 + 2.8 * ease(t / 0.44)
    for (let i = 0; i <= 40; i++) {
      let a = Math.exp(-(((i / 20 - 1 - f) / 0.24) ** 2))
      g.addColorStop(i / 40, 'rgba(255,230,184,' + 0.29 * a + ')')
    }
    oval(0, 0, r, r, g)
  })
  c.restore()
}
let frames,
  active = -1
const optics = [{}, {}]

let filmTime = 0,
  braid
const shoeBottom = 'M313 593 Q345 604 354 626 Q362 666 391 677 C516 713 767 694 869 645 Q980 596 1079 584 Q1237 579 1261 553'
const toeTop = 'M313 593 Q329 552 386 534 Q434 515 525 484'
const high = 'L1016 349 Q1099 344 1143 282 Q1174 248 1220 261 Q1242 265 1251 308 L1266 387 Q1292 505 1261 555'
const profile = path(
  toeTop +
    ' Q636 429 683 411 Q769 359 885 258 Q919 226 963 271 Q994 299 1004 338 ' +
    high +
    ' Q1243 582 1079 585 Q977 600 869 647 C767 696 516 714 390 678 Q358 663 353 626 Q337 603 313 593Z',
)
const bodyShoe = path(
  toeTop +
    ' Q665 551 753 490 L924 392 Q990 375 1023 348 ' +
    high.slice(high.indexOf('Q1099')) +
    ' Q1243 582 1079 585 Q977 600 869 647 C767 696 516 714 390 678 Q358 663 353 626 Q337 603 313 593Z',
)
const tongue = path(
  'M520 484 Q646 425 683 411 Q769 359 885 258 Q919 226 963 271 Q994 299 1004 338 L1039 361 Q1021 397 962 384 Q936 380 906 407 L754 495 Q693 528 634 531 Q591 530 520 484Z',
)
const sole = path(shoeBottom + ' L1274 609 Q1261 631 1051 653 C846 675 730 775 454 710 Q372 687 356 633 Q343 598 313 593Z')
const base = path(
  'M310 592 Q343 598 356 633 Q372 687 454 707 C730 773 846 673 1051 651 Q1261 628 1273 607 Q1280 624 1267 630 L1265 635 1241 644 1234 639 1227 648 1204 653 1196 646 1188 654 1164 658 1160 652 1151 661 1130 662 1125 655 1117 665 1090 667 1086 660 1074 670 1049 674 1044 665 1035 675 1009 679 1003 673 994 683 968 688 961 680 950 691 921 697 916 690 906 701 872 710 866 702 851 715 820 722 813 713 804 728 768 732 762 724 753 736 720 740 711 731 703 742 663 746 654 736 639 734 631 747 596 748 588 735 567 734 557 744 524 742 516 733 496 726 482 735 450 727 442 717 419 712 Q325 691 299 639 Q296 609 310 592Z',
)
function photo(piece) {
  c.save()
  c.clip(piece)
  c.drawImage(frames[7], 0, 0, 1672, 941)
  c.restore()
}
function weave() {
  if (braid) return braid
  const b = document.createElement('canvas')
  b.width = 192
  b.height = 26
  const g = b.getContext('2d')
  paint(g, frames[10], 37, 161, 1476, 400, 0, 0, 96, 26)
  g.translate(192, 0)
  g.scale(-1, 1)
  paint(g, frames[10], 37, 161, 1476, 400, 0, 0, 96, 26)
  g.globalCompositeOperation = 'screen'
  g.fillStyle = '#7a50274f'
  g.fillRect(0, 0, 192, 26)
  // Bağcığın yuvarlaklığı dokunun içinde: her parça için ayrıca boyanmaz
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalCompositeOperation = 'source-over'
  const round = g.createLinearGradient(0, -0.55, 0, 26.55)
  for (const [i, color] of ['#ffe3ad9c', '#ffdfaa2d', '#31170512', '#33130082'].entries()) round.addColorStop(i / 3, color)
  g.fillStyle = round
  g.fillRect(0, 0, 192, 26)
  return (braid = b)
}
function cord(pts, width, part = 1, offset = 0, cast = 4) {
  if (part <= 0.01) return
  const points = []
  let length = 0
  for (let i = 0; i < pts.length - 1; i += 3) {
    let [[a, b], [d, e], [f, g], [h, j]] = pts.slice(i, i + 4)
    for (let q = 0; q <= (i + 4 === pts.length ? 48 : 47); q++) {
      let t = q / 48,
        u = 1 - t,
        x = u ** 3 * a + 3 * u * u * t * d + 3 * t * t * u * f + t ** 3 * h,
        y = u ** 3 * b + 3 * u * u * t * e + 3 * t * t * u * g + t ** 3 * j
      let last = points.at(-1)
      if (last) length += Math.hypot(last.x - x, last.y - y)
      points.push({ x, y, length })
    }
  }
  let limit = length * part,
    stop = points.findIndex((v) => v.length >= limit)
  if (stop < 0) stop = points.length - 1
  if (stop < 1) return
  let l = points[stop - 1],
    r = points[stop],
    t = (limit - l.length) / (r.length - l.length || 1)
  r.x = l.x + (r.x - l.x) * t
  r.y = l.y + (r.y - l.y) * t
  const p = new Path2D()
  p.moveTo(points[0].x, points[0].y)
  for (let i = 1; i <= stop; i++) p.lineTo(points[i].x, points[i].y)
  c.save()
  c.globalAlpha *= ease(part / 0.2)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  if (cast) {
    c.save()
    c.translate(-cast * 0.55, cast)
    c.strokeStyle = '#190b0255'
    c.lineWidth = width + cast * 0.8
    c.stroke(p)
    c.restore()
  }
  c.strokeStyle = '#c5945c'
  c.lineWidth = width
  c.stroke(p)
  c.save()
  c.translate(0, -width * 0.045)
  c.lineWidth = width * 0.94
  c.strokeStyle = '#dec094'
  c.stroke(p)
  c.restore()
  let tile = weave()
  c.lineCap = 'butt'
  for (let i = 1; i <= stop; i++) {
    let a = points[i - 1],
      b = points[i],
      x = b.x - a.x,
      y = b.y - a.y,
      len = Math.hypot(x, y)
    if (len < 0.01) continue
    c.save()
    c.translate(a.x, a.y)
    c.rotate(Math.atan2(y, x))
    let z = 24 / width,
      start = ((((a.length + offset) * z) % 96) + 96) % 96
    c.drawImage(tile, start, 0, Math.min(94, (len + 1.1) * z), 26, -0.4, -width * 0.47, len + 1.1, width * 0.94)
    c.restore()
  }
  c.restore()
}
function tie(sec) {
  const knots = [
    [659, 494, 575, 452],
    [718, 467, 627, 451],
    [775, 436, 675, 421],
    [830, 405, 724, 387],
    [883, 374, 781, 357],
    [935, 347, 826, 319],
  ]
  if (sec > 7.46) {
    realLaces(1)
    return
  }
  for (let i = 0; i < 6; i++) {
    const [x, y, xx, yy] = knots[i],
      u = ease((sec - 6.385 - i * 0.142) / 0.364)
    if (u <= 0) continue
    const th = Math.sin(pi * u) * 25 + 5 * Math.sin(2 * pi * u)
    let points = [
      [xx, yy],
      [xx + 14, yy - 10 - th],
      [x - 8, y - 37 - th],
      [x, y],
    ]
    if (i && u > 0.48)
      cord(
        [
          [xx + 24, yy + 13],
          [xx + 8, yy - 4],
          [xx - 8, yy - 20],
          [xx - 12, yy - 20],
        ],
        19,
        ease((u - 0.48) / 0.52),
        18 * u,
      )
    cord(points.reverse(), 19, u, 38 * u)
    if (u < 0.93 && u > 0.04) {
      let v = 1 - u,
        [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = points
      let px = x0 * v ** 3 + 3 * x1 * u * v * v + 3 * x2 * v * u * u + x3 * u ** 3,
        py = y0 * v ** 3 + 3 * y1 * u * v * v + 3 * y2 * v * u * u + y3 * u ** 3
      c.save()
      c.translate(px, py)
      c.rotate(
        Math.atan2(
          (y1 - y0) * v * v + 2 * (y2 - y1) * v * u + (y3 - y2) * u * u,
          (x1 - x0) * v * v + 2 * (x2 - x1) * v * u + (x3 - x2) * u * u,
        ),
      )
      c.globalAlpha = ease(u / 0.18) * (1 - ease((u - 0.67) / 0.26))
      c.fillStyle = grad(0, 0, 6, ['#fff0c0', '#d8b171', '#90643d', '#62431c'])
      c.beginPath()
      c.roundRect(0, -5.8, 17, 11.6, 4)
      c.fill()
      c.restore()
    }
  }
  c.save()
  c.beginPath()
  for (let i = 0; i < 6; i++) {
    const [x, y] = knots[i],
      u = ease((sec - 6.573 - i * 0.142) / 0.184)
    if (u > 0) {
      c.moveTo(x, y)
      c.ellipse(x, y, 124 * u, 65 * u, 0.37, 0, 2 * pi)
    }
  }
  c.clip()
  realLaces(1)
  c.restore()
}
function loose(sec) {
  const t = ease((sec - 7.3) / 0.83)
  if (!t) return
  if (t >= 1) {
    tailLace(1)
    return
  }
  const route = [
    [935, 347],
    [984, 335],
    [993, 463],
    [951, 552],
    [909, 637],
    [906, 743],
    [1067, 736],
    [1152, 735],
    [1259, 710],
    [1266, 758],
    [1274, 843],
    [1027, 767],
    [910, 777],
    [792, 778],
    [790, 847],
    [760, 882],
  ]
  const i = Math.floor(t * 5),
    u = t * 5 - i
  const [[x, y], [a, b], [d, e], [f, g]] = route.slice(i * 3, i * 3 + 4)
  const q = 1 - u,
    px = x * q ** 3 + 3 * a * q * q * u + 3 * d * q * u * u + f * u ** 3,
    py = y * q ** 3 + 3 * b * q * q * u + 3 * e * q * u * u + g * u ** 3
  let a0 = 3 * (a - x) * q * q + 6 * (d - a) * q * u + 3 * (f - d) * u * u,
    b0 = 3 * (b - y) * q * q + 6 * (e - b) * q * u + 3 * (g - e) * u * u
  c.save()
  const bend = Math.sin(pi * t) * 0.13 - 0.042 * Math.sin(2 * pi * t)
  c.translate(935, 347)
  c.rotate(-bend)
  c.translate(-935, -347)
  c.save()
  c.beginPath()
  for (let k = 0; k <= i; k++) {
    let [[x, y], [a, b], [d, e], [f, g]] = route.slice(k * 3, k * 3 + 4)
    for (let j = 0; j <= 36 * (k === i ? u : 1); j++) {
      let v = j / 36,
        r = 1 - v,
        X = x * r ** 3 + 3 * a * r * r * v + 3 * d * r * v * v + f * v ** 3,
        Y = y * r ** 3 + 3 * b * r * r * v + 3 * e * r * v * v + g * v ** 3
      c.moveTo(X + 27, Y)
      c.arc(X, Y, 27, 0, pi * 2)
    }
  }
  c.clip()
  tailLace(1)
  c.restore()
  c.translate(px, py)
  c.rotate(Math.atan2(b0, a0))
  c.globalAlpha = 1 - ease((t - 0.93) / 0.07)
  c.fillStyle = grad(0, 0, 8, ['#e6cfa3', '#fff5ce', '#ae7941', '#563315'])
  c.beginPath()
  c.roundRect(7, -7, 42, 14, 6)
  c.fill()
  c.restore()
}

// Alt dikiş boyunca yuvarlak kesitler; her kesit yolun teğeti çevresinde döner
const lipPath = path('M520 484 Q591 530 634 531 Q693 528 754 495 L906 407 Q936 380 962 384 Q1021 397 1039 361')
const bodyPath = path(shoeBottom)
const floorPath = path('M323 598 Q343 598 356 633 Q372 687 454 707 C730 773 846 673 1051 651 Q1261 628 1273 607')
function returnEdge(curve, height, light, shift, tilt) {
  if (height < 0.15) return
  c.save()
  c.lineJoin = 'round'
  c.lineCap = 'round'
  const n = Math.max(5, Math.ceil(height * 1.35))

  for (let i = n; i >= 0; i--) {
    const a = i / n,
      theta = (1 - a) * 1.57
    let z = height * Math.cos(theta),
      xx = shift * z,
      yy = z * (0.85 + 0.15 * Math.sin(theta))
    c.save()
    c.translate(xx, yy)
    c.transform(1, 0, 0, 1 - z * tilt, 0, 470 * z * tilt)
    let g = c.createLinearGradient(330, 600, 1150, 530)
    const intensity = 0.37 + 0.44 * Math.sin(theta) + 0.23 * Math.exp(-Math.pow((a - 0.13) / 0.12, 2))
    for (let [u, v] of [
      [0, 0.8],
      [0.23, 0.57],
      [0.53, 0.96],
      [0.66, 0.74],
      [1, 1.29],
    ]) {
      const rgb = light.map((k) => Math.floor(k * v * intensity))
      g.addColorStop(u, 'rgb(' + rgb.join(',') + ')')
    }
    c.strokeStyle = g
    c.lineWidth = 1.9 + height / n
    c.stroke(curve)
    c.restore()
  }
  c.restore()
}
/**
 * Bir parçanın altındakine düşen yumuşak gölge: kaydırılmış 24 kat. Üçte bir boyda çizilip büyütülür; tam boyda ekranın yaklaşık
 * yüz kez boyanması demekti ve zayıf ekran kartında kare kaçırıyordu.
 */
let shadePlane
function throwShade(mask, x, y, gap, opacity) {
  const W = c.canvas.width,
    H = c.canvas.height,
    w = Math.ceil(W / 3),
    h = Math.ceil(H / 3)
  if (!shadePlane) shadePlane = document.createElement('canvas')
  if (shadePlane.width !== w || shadePlane.height !== h) {
    shadePlane.width = w
    shadePlane.height = h
  }
  const d = shadePlane.getContext('2d')
  d.setTransform(1, 0, 0, 1, 0, 0)
  d.clearRect(0, 0, w, h)
  const at = new DOMMatrix([w / W, 0, 0, h / H, 0, 0]).multiply(c.getTransform())
  d.fillStyle = 'rgba(0,0,0,' + opacity * 0.066 + ')'
  for (let j = 0; j < 24; j++) {
    const phi = j * 2.399963,
      r = gap * 2.4 * Math.pow((j + 0.5) / 24, 1.6)
    d.setTransform(at)
    d.translate(x + Math.cos(phi) * r, y + Math.sin(phi) * r)
    d.fill(mask)
  }
  // Renk sonda verilir: çok saydam katlarda renk yuvarlanıp kızıla kayıyor
  d.setTransform(1, 0, 0, 1, 0, 0)
  d.globalCompositeOperation = 'source-in'
  d.fillStyle = 'rgb(26,10,2)'
  d.fillRect(0, 0, w, h)
  d.globalCompositeOperation = 'source-over'
  c.save()
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.drawImage(shadePlane, 0, 0, W, H)
  c.restore()
}
function lockIn(sec, begin, end, k) {
  const u = Math.min(1, Math.max(0, (sec - begin) / (end - begin)))
  if (u < 1) return end === 7.89 ? (1 - u) * (1 + u - 0.46 * u * u) : (1 - u) ** 2 * (1 + 2 * u + (k < 0.02 ? 1.05 : 1.83) * u * u)
  const t = (sec - end) / (k < 0.02 ? 0.109 : 0.157)
  return t >= 1 ? 0 : -k * Math.sin(t * pi * 1.65) * Math.exp(-3 * t) * (1 - t)
}
const pads = []
function lining(dark) {
  c.save()
  let layer = dark
    ? path(
        'M317 597 C370 556 488 536 699 505 C902 473 1227 442 1273 609 Q1261 630 1051 653 C846 675 730 775 454 709 Q372 689 356 635 Q343 598 317 597Z',
      )
    : path(
        'M317 593 C333 526 476 489 638 463 C880 419 1229 408 1261 556 Q1243 580 1078 584 Q963 598 869 645 C767 694 516 713 391 677 Q360 663 353 626 Q345 604 317 593Z',
      )
  c.clip(layer)
  c.fillStyle = grad(0, 571, 129, dark ? ['#391e12', '#77462a', '#422310'] : ['#825734', '#d5ac76', '#a8764d'])
  c.fill(layer)
  const idx = dark ? 1 : 0
  if (!pads[idx]) {
    const a = (pads[idx] = document.createElement('canvas'))
    a.width = 1240
    a.height = 550
    const g = a.getContext('2d')
    g.imageSmoothingQuality = 'high'
    const w = dark ? 254 : 197,
      h = dark ? 86 : 64
    for (let i = 0; i * w < a.width; i++)
      for (let j = 0; j * h < a.height; j++) {
        g.save()
        g.translate((i + (i % 2)) * w, (j + (j % 2)) * h)
        g.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1)
        paint(g, frames[11], dark ? 903 : 937, dark ? 457 : 32, dark ? 825 : 768, dark ? 416 : 378, 0, 0, w + 0.55, h + 0.55)
        g.restore()
      }
  }
  c.save()
  c.translate(167, 419)
  c.transform(1, -0.137, 0.065, 1, 0, 0)
  c.globalAlpha = dark ? 0.88 : 0.72
  c.drawImage(pads[idx], 0, 0)
  c.restore()
  const shade = c.createLinearGradient(368, 712, 1092, 414)
  ;['#240f066b', '#32160536', '#5a372211', '#ffe2a443'].forEach((v, i) => shade.addColorStop(i / 3, v))
  c.fillStyle = shade
  c.fill(layer)
  c.lineWidth = 29
  c.strokeStyle = dark ? '#351708a9' : '#79422270'
  c.stroke(layer)
  if (dark) shadow(757, 563, 542, 163, 0.87)
  c.strokeStyle = dark ? '#31120296' : '#fff4bf85'
  c.lineWidth = 11
  c.stroke(layer)
  c.setLineDash([6, 5])
  c.lineWidth = 2
  c.strokeStyle = '#3e200885'
  c.translate(0, -13)
  c.stroke(layer)
  c.restore()
}
function realLaces(alpha) {
  c.save()
  c.globalAlpha = alpha
  c.clip(
    path(
      'M551 468 L583 447 L623 438 L627 426 L648 415 L654 423 L681 409 L674 396 L692 386 L702 395 L727 378 L721 366 L741 353 L751 365 L771 346 L762 335 L780 323 L793 332 L808 318 L797 305 L817 293 L835 311 Q896 306 927 325 Q955 327 952 350 L927 370 L911 348 L899 390 L847 415 L817 429 L798 452 L751 462 L732 484 L690 495 L673 515 Q624 512 551 468Z',
    ),
  )
  c.drawImage(frames[9], 0, 0, 1672, 941)
  c.restore()
}
function tailLace(alpha) {
  c.save()
  c.globalAlpha = alpha
  c.clip(
    path(
      'M926 343 C941 323 966 343 978 367 C1026 526 921 562 939 661 C954 739 1046 725 1108 720 C1203 705 1303 720 1272 785 C1211 866 869 752 791 847 L771 892 L749 888 L769 837 C818 745 966 754 1044 766 C1165 775 1223 799 1251 768 Q1241 750 1149 753 C1039 758 923 756 917 657 C908 579 1010 429 926 343Z',
    ),
  )
  c.drawImage(frames[9], 0, 0, 1672, 941)
  c.restore()
}
function runShoe(sec) {
  const rise = 1 - ease((sec - 6.425) / 0.835),
    land = ease((sec - 7.13) / 0.93),
    fit = Math.min(1, frameH / 1600)
  const H = portrait ? 500 : 836
  const s0 = portrait ? 0.766 * fit : 0.854
  const scale = s0 * Math.pow(3.62 / s0, rise) * (1 + 0.84 * (1 - ease((sec - 6.18) / 0.53))) + 0.05 * land
  const flange = lockIn(sec, 6.91, 7.46, 0.012),
    mid = lockIn(sec, 6.98, 7.54, 0.009),
    upper = lockIn(sec, 7.025, 7.73, 0.026)
  const drop = lockIn(sec, 7.565, 7.89, 0.017),
    hit = pressure(sec - 7.89, 0.164)
  c.save()
  c.translate(H + (portrait ? 0 : 45 * rise), frameH * 0.5)
  let rs = (portrait ? (frameH / 941) * 1.14 : 1.07) + rise * 0.49
  c.scale(rs, rs)
  c.drawImage(frames[8], -836, -470, 1672, 941)
  c.restore()
  const dx = portrait ? 493 : 856 + 192 * land,
    dy = frameH * (portrait ? 0.545 + 0.04 * land : 0.47 + 0.055 * land)
  c.save()
  c.translate(dx * (1 - rise) + H * rise, dy * (1 - rise) + frameH * 0.5 * rise)
  c.scale(scale, scale)
  c.rotate(0.16 * (1 - ease((sec - 6.08) / 0.32)) - 0.086 * rise + 0.018 * Math.sin(pi * land))
  c.translate(-805 + 147 * rise, -492 - 2 * rise)
  c.translate(0, 106 * rise + 22 * Math.sin(pi * rise))
  c.save()
  c.translate(0, 747)
  c.scale(1 + 0.008 * hit, 1 - 0.021 * hit)
  c.translate(0, -747)
  c.save()
  c.translate(788, 706 + 126 * mid + 35 * drop)
  c.rotate(-0.124)
  shadow(58, -6, 531, 22, 0.7 * (1 - drop))
  shadow(310, -17, 261, 29, 0.9 * land)
  shadow(205, -6, 327, 43, 0.84 * land)
  shadow(-108, 0, 702, 135, 0.42 + 0.34 * land)
  shadow(-65, 0, 532, 64, 0.33 + 0.66 * land)
  shadow(-187, 3, 338, 33, 0.88 * land)
  c.restore()
  c.translate(0, -22 * drop - 19 * (1 - rise) * drop + 2.2 * hit)
  c.translate(635, 731)
  c.rotate((1 - rise) * (-0.024 * drop + 0.004 * hit))
  c.translate(-635, -731)
  local(816, 674, 69 * mid, 127 * mid, -0.034 * mid, 1, () => {
    lining(true)
    c.save()
    c.clip(
      path(
        'M317 597 C370 556 488 536 699 505 C902 473 1227 442 1273 609 Q1261 630 1051 653 C846 675 730 775 454 709 Q372 689 356 635 Q343 598 317 597Z',
      ),
    )
    throwShade(profile, -169 * mid, 19 - 79 * mid, 2 + 14 * mid, 0.91 - 0.43 * mid)
    c.restore()
    photo(base)
  })
  local(816, 647, -54 * flange, 18 * flange, 0.031 * flange, 1, () => {
    lining(false)
    c.save()
    c.clip(
      path(
        'M317 593 C333 526 476 489 638 463 C880 419 1229 408 1261 556 Q1243 580 1078 584 Q963 598 869 645 C767 694 516 713 391 677 Q360 663 353 626 Q345 604 317 593Z',
      ),
    )
    throwShade(profile, 51 * flange - 66 * upper, 5 - 69 * upper, 2 + 17 * upper, 0.88 - 0.49 * upper)
    c.restore()
    returnEdge(floorPath, 3 * flange, [183, 131, 85], 0.21, 0.00048)
    photo(sole)
    if (flange > 0.001) {
      c.save()
      c.clip(sole)
      c.fillStyle = grad(365, 647, 80, ['#ab7951', '#deb585', '#ffe0bc00'])
      c.globalAlpha = Math.min(1, flange * 4)
      c.fillRect(300, 578, 155, 146)
      c.restore()
    }
  })
  local(818, 510, 0, -84 * upper - 69 * upper * (1 - rise), -0.014 * upper * (1 - rise), 1, () => {
    returnEdge(bodyPath, 12 * upper, [98, 72, 38], 0.31, 0.00079)
    photo(bodyShoe)
    const float = lockIn(sec, 6.92, 7.395, 0.026)
    if (float > 0 && rise < 1) {
      c.save()
      c.clip(bodyShoe)
      throwShade(tongue, -46 * float * (1 - rise), 9 - 34 * float * (1 - rise), 1 + 6 * float, 0.81 - 0.29 * float)
      c.restore()
    }
    local(658, 494, -36 * float * (1 - rise), -61 * float * (1 - rise), 0.07 * float * (1 - rise), 1, () => {
      returnEdge(lipPath, 9 * float * (1 - rise), [84, 70, 40], 0.34, 0.0007)
      photo(tongue)
      tie(sec)
      loose(sec)
    })
  })
  c.restore()
  c.restore()
  const copy = ease((sec - 7.47) / 0.335) * (1 - ease((sec - 8.105) / 0.14))
  if (copy > 0) (portrait ? topTitle : sideTitle)('adımın.', copy)
}
const planes = {}
/** Netliği kaçmış çekim: ayrı yüzeyde çizilip bulanıklaştırılır. Belirgin bulanıkta yarı boy yeter, fark görünmez */
function lensShot(render, opacity, blur) {
  if (!opacity) return
  if (blur < 0.02 && opacity === 1) {
    render()
    return
  }
  const divisor = blur > 0.8 ? 2 : 1,
    logical = portrait ? 1000 : 1672
  const surface = (name) => {
    const el = (planes[name] ??= document.createElement('canvas')),
      w = Math.round(cv.width / divisor),
      h = Math.round(cv.height / divisor)
    if (el.width !== w || el.height !== h) {
      el.width = w
      el.height = h
    }
    return el
  }
  let plane = surface('shot' + divisor)
  const prev = c
  c = plane.getContext('2d')
  c.setTransform(plane.width / logical, 0, 0, plane.height / frameH, 0, 0)
  c.clearRect(0, 0, logical, frameH)
  try {
    render()
  } finally {
    c = prev
  }
  const radius = (blur * plane.width) / logical
  if (divisor > 1) {
    const soft = surface('soft'),
      d = soft.getContext('2d')
    d.clearRect(0, 0, soft.width, soft.height)
    blurred(d, plane, 0, 0, plane.width, plane.height, radius)
    plane = soft
  }
  c.save()
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.globalAlpha = opacity
  if (divisor === 1 && blur > 0.5) blurred(c, plane, 0, 0, cv.width, cv.height, radius)
  else c.drawImage(plane, 0, 0, cv.width, cv.height)
  c.restore()
}
function handover(sec, p, t) {
  if (sec <= 5.56) {
    watch(p, t)
    return
  }
  if (sec >= 6.49) {
    runShoe(sec)
    return
  }
  const H = portrait ? 500 : 836,
    J = frameH * 0.5,
    T = (a, b) => ease((sec - a) / (b - a))
  const enter = T(5.56, 6.206),
    travel = T(5.56, 6.46),
    shift = T(6.058, 6.27)
  const ax = portrait ? 460 : 1073,
    ay = frameH * (portrait ? 0.575 : 0.488)
  const x = ax + (H - ax) * travel - (portrait ? 90 : 143) * Math.sin(pi * travel)
  const y = ay + (J - ay) * travel + 59 * Math.sin(pi * travel * 2)
  const z = portrait ? 1.175 * Math.min(1, frameH / 1700) : 0.915
  const mag = Math.exp(Math.log(9.4 / z) * enter)
  const turn = -0.37 * enter
  const rack = Math.sin(pi * shift)
  c.save()
  c.fillStyle = '#211508'
  c.fillRect(0, 0, 2 * H, 2 * J)
  if (shift < 1)
    lensShot(
      () => {
        c.save()
        c.translate(x, y)
        c.rotate(turn)
        c.scale(mag, mag)
        c.translate(-ax, -ay)
        // Bütün köşeler kadranın içindeyse tamamen örtülen katmanlar çizilmez
        const inside = p === 1 && Math.hypot(H + Math.abs(H - x), J + Math.abs(J - y)) < 155 * mag * z
        watch(p, t, inside)
        c.restore()
      },
      1,
      1.05 * enter + 4.2 * rack,
    )
  if (shift > 0)
    lensShot(
      () => {
        c.save()
        c.translate(x, y)
        c.rotate(0.18 * (1 - travel))
        c.translate(-H, -J)
        runShoe(sec)
        c.restore()
        if (shift < 1) {
          // Işık kadranda saniye ibresinin ardından ilerler
          const a = 1.21 + 0.25 * shift,
            span = Math.abs(Math.cos(a)) * H + Math.sin(a) * J
          const low = (1 - 2 * shift) * span * 1.21
          const ray = c.createLinearGradient(
            x + (low - 0.078 * span) * Math.cos(a),
            y + (low - 0.078 * span) * Math.sin(a),
            x + (low + 0.078 * span) * Math.cos(a),
            y + (low + 0.078 * span) * Math.sin(a),
          )
          ray.addColorStop(0, '#ffffff00')
          ray.addColorStop(0.5, '#ffffff80')
          ray.addColorStop(1, '#fff')
          c.save()
          c.globalCompositeOperation = 'destination-in'
          c.fillStyle = ray
          c.fillRect(0, 0, H * 2, J * 2)
          c.restore()
        }
      },
      1,
      4.2 * rack + 1.2 * (1 - shift),
    )
  c.restore()
}

let atelier
function makeRoom() {
  const base =
    'M944 693 L988 693 L985 741 L1157 748 L1158 767 L1152 773 L1140 773 L1140 767 L1065 774 L1249 827 L1253 857 Q1249 862 1230 859 L1229 834 L984 790 L955 790 L782 851 L780 874 L773 879 L758 878 L760 849 L883 780 L747 771 L743 778 L730 776 L732 754 L944 742 L944 713Z'
  const tub =
    'M579 404 Q580 397 601 397 Q763 389 870 401 Q911 411 932 359 L971 284 C1003 215 1043 215 1163 211 C1250 207 1352 201 1380 219 C1417 239 1392 332 1366 422 Q1376 437 1354 454 C1283 601 1276 651 1200 676 C1131 705 805 711 643 660 Q538 636 547 578 C550 528 598 504 595 450 Q594 427 581 415Z'
  const seat =
    'M546 561 C562 489 634 481 703 478 C768 474 810 483 878 484 C957 486 977 510 1039 505 C1050 537 1043 575 1034 600 Q959 686 773 671 C689 661 573 647 552 607 Q541 588 546 561Z'
  const back =
    'M902 471 C912 411 958 291 995 249 Q1030 210 1095 211 L1315 205 Q1399 199 1370 291 L1340 359 Q1190 365 1092 402 L1031 481 Q977 480 943 476Z'
  const far = 'M586 501 Q612 448 576 413 Q564 387 607 373 C638 360 798 368 841 369 Q912 373 914 401 L886 484 Q661 464 586 501Z'
  const near =
    'M1037 599 C1038 525 1041 455 1109 419 Q1151 397 1205 398 L1326 396 Q1373 398 1372 427 Q1371 465 1326 464 L1163 467 C1098 468 1106 531 1037 606Z'
  const head = 'M1060 145 C1068 85 1096 90 1150 85 L1330 70 Q1369 66 1369 114 Q1376 191 1340 195 Q1239 204 1109 201 Q1055 204 1060 145Z'
  function pole(x, y, w, h) {
    const g = k.createLinearGradient(x, 0, x + w, 0)
    ;['#140e0b', '#463329', '#201813', '#130d0a', '#a9835f', '#241b13'].forEach((a, i) => g.addColorStop(i / 5, a))
    k.fillStyle = g
    k.fillRect(x, y, w, h)
  }
  const rim =
    'M544 576 C551 642 679 663 805 671 C936 679 1008 638 1040 594 C1090 533 1086 473 1160 466 L1350 456 C1286 592 1279 667 1167 684 Q981 713 770 679 Q544 657 544 576Z'
  const PI = Math.PI
  function build(id, src, outline, origin, depth) {
    let buf = document.createElement('canvas')
    buf.width = W
    buf.height = H
    k = buf.getContext('2d', { willReadFrequently: true })
    function draw(pic, shape) {
      k.save()
      k.clip(new Path2D(shape))
      k.drawImage(img[pic], 0, 0, W, H)
      k.restore()
    }
    function leather(shape, box, sliver, colors) {
      k.save()
      k.clip(new Path2D(shape))
      let [x, y, w, h] = box
      paint(k, img[0], ...sliver, x, y, w, h)
      let g = k.createLinearGradient(x, y, x, y + h)
      colors.forEach((a, i) => g.addColorStop(i / (colors.length - 1), a))
      k.fillStyle = g
      k.fillRect(x, y, w, h)
      k.strokeStyle = '#2e130ba1'
      k.lineWidth = 5
      k.stroke(new Path2D(shape))
      k.restore()
    }
    if (id === 0) {
      pole(948, 633, 34, 92)
      pole(954, 619, 22, 21)
      k.fillStyle = '#39291c'
      k.beginPath()
      k.ellipse(965, 619, 11, 3, 0, 0, PI * 2)
      k.fill()
    }
    if (id === 2)
      leather(
        'M575 408 Q599 451 577 516 Q590 544 843 513 Q904 498 913 394Z',
        [570, 390, 350, 160],
        [681, 536, 209, 85],
        ['#250c0099', '#160600a9', '#100400ec'],
      )
    if (id === 3) draw(3, 'M901 470 Q934 339 1010 279 L1343 275 L1362 310 Q1301 566 1260 550 C1153 514 1014 518 901 470Z')
    if (id === 6) {
      pole(1147, 193, 18, 19)
      pole(1295, 189, 18, 18)
    }
    draw(src, outline)
    if (id === 3) {
      k.save()
      k.clip(new Path2D('M903 444 L990 267 L1369 280 C1330 425 1295 550 1255 548 C1100 505 1001 526 902 470Z'))
      k.globalCompositeOperation = 'destination-over'
      k.drawImage(img[3], 0, 0, W, H)
      k.restore()
    }

    let mask = k.getImageData(0, 0, W, H).data,
      dist = new Float32Array(W * H)
    for (let i = 0; i < dist.length; i++) dist[i] = mask[i * 4 + 3] > 100 ? 1000 : 0
    for (let i = W; i < dist.length; i++)
      if (dist[i]) dist[i] = Math.min(dist[i - 1] + 1, dist[i - W] + 1, dist[i - W - 1] + 1.414, dist[i - W + 1] + 1.414)
    for (let i = dist.length - W - 1; i >= 0; i--)
      if (dist[i]) dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + W] + 1, dist[i + W + 1] + 1.414, dist[i + W - 1] + 1.414)
    let surface = buf
    if (lite) {
      surface = document.createElement('canvas')
      surface.width = 1037
      surface.height = 583
      surface.getContext('2d').drawImage(buf, 0, 0, 1037, 583)
    }
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, surface)
    surface.width = 1
    buf.width = 1
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    const mesh = [],
      indexes = [],
      stride = lite ? 8 : 6
    let cols = 0
    for (let y = 0; y <= H + stride; y += stride) {
      let n = 0
      for (let x = 0; x <= W + stride; x += stride) {
        const i = mesh.length / 3,
          d = dist[y * W + x] || 0
        const round = Math.sqrt(1 - Math.pow(1 - Math.min(d / 52, 1), 2))
        let z = depth * round
        if (id === 1 || id === 8) z += 0.24 * (y - 420) + 0.00062 * (x - 947) ** 2
        if (id === 0) z = (y - 770) * 1.65
        if (id === 4) z += (y - 570) * 0.48
        if (id === 3) z += 0.23 * (y - 340)
        mesh.push(x, y, z)
        if (
          x &&
          y &&
          (id === 7 ||
            dist[y * W + x] ||
            dist[(y - stride) * W + x] ||
            dist[y * W + x - stride] ||
            dist[(y - stride) * W + x - stride] ||
            dist[(y - 3) * W + x - 3])
        )
          indexes.push(i - cols - 1, i - cols, i, i - cols - 1, i, i - 1)
        n++
      }
      cols = n
    }
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indexes), gl.STATIC_DRAW)
    return { origin, tex, vao, count: indexes.length, side: roll(id, origin) }
  }
  // Temas çizgisinden başlayan kavisli yan yüzler; derinlik kamera koordinatında
  function roll(id) {
    const profiles = {
      2: ['M579 502 Q595 526 705 522 Q823 516 866 503 Q895 492 906 431', 31, -0.2, 0.08],
      3: ['M916 462 Q980 504 1123 518 Q1198 531 1258 546 Q1295 537 1330 416 L1363 301', 85, 0.13, 0.21],
      4: ['M561 602 Q573 646 775 667 Q963 680 1031 598 Q1045 568 1037 526', 82, 0.12, 0.155],
      5: ['M1060 560 C1106 528 1098 466 1163 464 L1326 461 Q1361 460 1369 430', 44, -0.18, 0.14],
      6: ['M1064 158 Q1068 199 1108 198 Q1238 201 1340 192 Q1363 188 1366 155', 29, -0.06, 0.08],
    }
    if (!profiles[id]) return null
    const [d, h, side, drop] = profiles[id],
      curve = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    curve.setAttribute('d', d)
    const len = curve.getTotalLength(),
      N = Math.ceil(len / 3),
      R = 13,
      v = [],
      idx = []
    for (let i = 0; i <= N; i++) {
      let s = (i * len) / N,
        a = curve.getPointAtLength(s),
        b = curve.getPointAtLength(Math.min(len, s + 2)),
        e = curve.getPointAtLength(Math.max(0, s - 2))
      let slope = Math.atan2(b.y - e.y, b.x - e.x),
        nx = -Math.sin(slope),
        ny = Math.cos(slope),
        taper = smooth(Math.min(s, len - s) / 37)
      for (let j = 0; j <= R; j++) {
        const t = j / R,
          round = Math.sin(t * PI),
          l = h * taper
        const bevel = l * 0.061 * round - (id === 6 ? 23 : 17) * (1 - t)
        const x = a.x + nx * bevel + side * l * t,
          y = a.y + ny * bevel + drop * l * t,
          z = -l * t
        v.push(x, y, z, s / 150, t, nx, ny, taper)
        if (i && j) {
          let m = i * (R + 1) + j
          idx.push(m - R - 2, m - 1, m, m - R - 2, m, m - R - 1)
        }
      }
    }
    let vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, i === 1 ? 2 : 3, gl.FLOAT, false, 32, [0, 12, 20][i])
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW)
    return { vao, count: idx.length }
  }

  const W = 1672,
    H = 941,
    cv = document.createElement('canvas'),
    gl = cv.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: false })
  let k, img, parts
  if (!gl) throw Error('WebGL2')
  cv.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    fail()
  })
  const program = gl.createProgram()
  function shader(type, source) {
    let sh = gl.createShader(type)
    gl.shaderSource(sh, '#version 300 es\n' + source)
    gl.compileShader(sh)
    gl.attachShader(program, sh)
  }
  shader(
    gl.VERTEX_SHADER,
    `
layout(location=0) in vec3 point;
layout(location=1) in vec2 strip;
layout(location=2) in vec3 normal0;
uniform float edge;
out vec2 st;
out vec3 normalEdge;
uniform vec2 center;
uniform vec3 move,turn,cam;uniform vec4 lens;uniform highp int index;uniform vec2 port;
uniform float compress;
out vec2 uv;
out float light;
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
 st=strip;normalEdge=normal0;uv=point.xy/vec2(1672.,941.);
 vec3 p=point-vec3(center,0.);
 p.y*=1.-compress;p.x*=1.+compress*.28;
 p.xz=rot(turn.y)*p.xz;p.yz=rot(turn.x)*p.yz;p.xy=rot(turn.z)*p.xy;
 light=1.+turn.y*.29+turn.x*.38+.08*sin(uv.x*19.)*turn.y;
 p+=vec3(center,0.)+move;
 vec2 f=vec2(836.,470.5);
 vec2 q=(p.xy-f)*(2600.-(edge>0.?0.:point.z))/(2600.-p.z);
 q=q*cam.z+cam.xy;
 if(index==7){
 q=(point.xy-f)*(cam.z+.023)*vec2(1.,port.y/941.)+cam.xy;
 }else{q=q*port.x+vec2(port.x<.999?-116.+111.*clamp((1.-cam.z)/.248,0.,1.):0.,port.x<.999?.108*port.y:0.);}
 q=rot(lens.w)*(q-lens.xy)*lens.z;
 gl_Position=vec4(q/vec2(port.x<.999?500.:836.,port.y*.5)*vec2(1.,-1.),0.,1.);
}`,
  )
  shader(
    gl.FRAGMENT_SHADER,
    `
precision highp float;
in vec2 uv;
in float light;
uniform float front;uniform sampler2D surface,detail,vertical;uniform vec2 port;uniform vec4 lens;
uniform highp int index;
uniform vec4 state;
uniform float strength;
out vec4 color;
float shade(vec2 p,vec2 size){vec2 d=p/size;return exp(-dot(d,d));}
in vec2 st;
in vec3 normalEdge;
uniform float edge;
uniform vec3 phases;
uniform sampler2D leather,seatTex,spineTex,armTex;
float castOcclusion(sampler2D source,vec2 pos,vec2 offset,float blur){
 vec2 q=(pos-offset)/vec2(1672.,941.);
 return textureLod(source,clamp(q,0.,1.),blur).a;
}
void main(){
 if(edge>0.){
 float v=st.y;float lit=clamp(.5+.48*normalEdge.x-.35*normalEdge.y,.05,1.);
 vec2 tc=vec2(655.+(1.-abs(fract(st.x*.55)*2.-1.))*245.,545.+v*81.);
 vec3 skin=texture(leather,tc/vec2(1672.,941.)).rgb;
 float piping=exp(-pow(abs(v-.18)*20.,2.));
 float groove=exp(-pow(abs(v-.29)*31.,2.));
 float value=(.48+.47*lit+.17*piping-.18*groove)*(.97-.41*v);
 color=vec4(skin*value,1.)*edge;return;
 }
 vec4 s=texture(surface,uv);vec2 x=uv*vec2(1672.,941.);
 float a=1.;
 if(index==7){
 float bokeh=clamp(log2(max(lens.z,1.))*.54,0.,2.6);
 if(port.x<.999)s=textureLod(vertical,uv,bokeh);
 else if(lens.z>1.1)s=textureLod(surface,uv,bokeh);
 float t=state.x;
 vec2 q=((x-vec2(836.,470.5))*(1.+.048*(1.-state.w))+vec2(-12.,-9.)*(1.-state.w)-vec2(-41.,105.)*state.w)/(1.-.248*state.w)+vec2(836.,470.5);
 if(port.x<.999)q=((uv-.5)*vec2(1000.,port.y)*(1.023+.048*(1.-state.w))+vec2(-12.,-9.)*(1.-state.w)-vec2(-116.+111.*state.w,.108*port.y))/port.x;
 if(port.x<.999)q=(q-vec2(-41.,105.)*state.w)/(1.-.248*state.w)+vec2(836.,470.5);
 a-=.31*shade(q-vec2(830.-102.*t,808.),vec2(383.+t*106.,82.+31.*t));
 a-=.17*shade(q-vec2(956.,758.),vec2(226.,26.));
 a-=.44*shade(q-vec2(765.,877.),vec2(44.,7.))+.44*shade(q-vec2(1241.,859.),vec2(34.,6.));
 a-=.34*shade(q-vec2(735.,776.),vec2(23.,6.))+.37*shade(q-vec2(1148.,773.),vec2(28.,6.));
 a-=.18*shade(q-vec2(682.-485.*state.y,827.),vec2(223.,65.+26.*state.y));
 a-=.1*shade(q-vec2(966.+361.*phases.y,791.),vec2(140.,45.));
 a-=.15*shade(q-vec2(921.-310.*state.z,765.),vec2(213.,49.));
 }
 if(index==1||index==8){
 float t=state.y,u=state.z,w=state.w;
 vec2 rel=vec2(6.,118.)*state.x;
 vec2 so=vec2(-11.-554.*t,18.-117.*t-51.*sin(3.14159*t))+rel;
 vec2 bo=vec2(-17.-341.*u,22.-245.*u)+rel;
 vec2 ao=vec2(-9.+367.*w,17.-223.*w-36.*sin(3.14159*w))+rel;
 if(index==1){
 a*=1.-(.61-.34*t)*castOcclusion(seatTex,x,so,3.1+3.1*t);
 a*=1.-(.47-.26*u)*castOcclusion(spineTex,x,bo,3.6+2.8*u);
 a-=.28*shade(x-vec2(735.-365.*phases.x,451.-289.*phases.x),vec2(166.,54.));
 }
 a*=1.-(.5-.28*w)*castOcclusion(armTex,x,ao,2.6+3.4*w);
 }
 if(index==4||index==3){
 vec2 localShift=index==4?vec2(-534.*state.y,-146.*state.y-48.*sin(3.14159*state.y)):vec2(-298.*state.z,-305.*state.z);
 vec2 off=vec2(-12.+352.*state.w,14.-202.*state.w)+vec2(-35.,0.)*sin(3.14159*state.w);
 a*=1.-(.48-.34*state.w)*castOcclusion(armTex,x+localShift,off,3.+3.*state.w);
 if(index==3)a-=.33*shade(x-vec2(1190.+99.*phases.z,211.-250.*phases.z),vec2(176.,21.+42.*phases.z));
 }
 if(index==5&&lens.z>2.){
 float u=(x.x-1147.)*9.4+745.;
 float line=433.+17.*exp(clamp((1147.-x.x)/39.,-5.,3.));
 float curve=282.+116.*exp(clamp((745.-u)/330.,-4.,2.));
 float v=(x.y-line)*9.4+curve;
 vec2 tc=vec2(u/1672.,v/941.);
 vec2 axis=min(tc,1.-tc);
 float w=smoothstep(.0,.12,min(axis.x,axis.y))*smoothstep(2.,9.,lens.z);
 float u0=clamp(u*.25,40.,420.);
 const float xs[15]=float[15](40.,58.,79.,103.,130.,157.,186.,215.,245.,275.,307.,336.,365.,392.,420.);
 const float ys[15]=float[15](230.,202.,175.,151.,129.,112.,99.,90.,84.,81.,78.,76.,74.,73.,72.);
 float knot=0.,lineY=230.;
 for(int n=0;n<14;n++){
 float r=clamp((u0-xs[n])/(xs[n+1]-xs[n]),0.,1.);
 knot+=r;lineY+=(ys[n+1]-ys[n])*r;
 }
 float offset=v-lineY*4.;
 float dU=u-front;
 float span=fract(knot);
 float anchor=exp(-pow(abs(fract(knot+.5)-.5)*8.,2.));
 float run=sin(3.141593*span);
 float travel=exp(-pow(abs(dU-25.)/122.,2.));
 float release=smoothstep(-62.,132.,dU);
 float lift=(10.5*release+4.5*travel)*run*run;
 float around=exp(-pow(abs(offset)/51.,2.));
 float seat=travel*anchor;
 float sag=anchor*release*3.9;
 float pickup=lift-sag-2.25*seat;
 vec2 warp=vec2(-(1.1*travel+1.75*seat),pickup+offset*(.085*seat-.08*anchor*release))*around;
 vec4 d=texture(detail,clamp(tc+warp/vec2(1672.,941.),.0,1.));
 float groove=exp(-pow(abs(offset-6.)/9.,2.));
 float cap=exp(-pow(abs(offset+18.)/12.,2.));
 float pressure=seat*around;
 d.rgb*=1.-.41*groove*release*run-.17*pressure+.14*cap*seat;
 d.rgb*=1.+.13*travel*exp(-pow(abs(offset+pickup)/9.,2.))*(.43+.57*anchor);

 d.rgb*=vec3(.94,.966,.99);
 s.rgb=mix(s.rgb,d.rgb*s.a,w);
 }
 color=vec4(s.rgb*max(.24,a)*light,s.a)*strength;
}`,
  )
  gl.linkProgram(program)
  let U
  function bindPrograms() {
    for (const p of [program, threadProgram]) if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
    gl.useProgram(program)
    U = Object.fromEntries(
      [
        'front',
        'lens',
        'port',
        'detail',
        'vertical',
        'center',
        'move',
        'turn',
        'cam',
        'compress',
        'strength',
        'index',
        'state',
        'phases',
        'edge',
        'leather',
        'seatTex',
        'spineTex',
        'armTex',
      ].map((n) => [n, gl.getUniformLocation(program, n)]),
    )
  }
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const clamp = (v) => Math.min(1, Math.max(0, v)),
    smooth = (v) => ((v = clamp(v)), v * v * (3 - 2 * v))
  function draw(p, sec, w, h, isTall) {
    if (cv.width !== w || cv.height !== h) {
      cv.width = w
      cv.height = h
    }
    const T = (a, b) => smooth((sec - a) / (b - a))
    gl.uniform1f(U.front, seamTip(sec))
    const progress = opticsAt(sec).pan
    const magnification = opticsAt(sec).mag
    const factor = isTall ? 0.61 + 0.34 * T(10.53, 11.42) : 1
    const x = 1112 + 97 * progress,
      y = 433 + 17 * Math.exp((1147 - x) / 39)
    let X = x - 1200,
      Z = 18,
      Y = y - 453
    function spin(a, b, r) {
      return [a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r)]
    }
    ;[X, Z] = spin(X, Z, 0.102)
    ;[Y, Z] = spin(Y, Z, 0.178)
    ;[X, Y] = spin(X, Y, 0.078)
    let z = (2600 - 18) / (2600 - Z - 97)
    X = ((X + 1611 - 836) * z * 0.752 - 41) * factor + (isTall ? -5 : 0)
    Y = ((Y + 194 - 470.5) * z * 0.752 + 105) * factor + (isTall ? 0.108 * frameH : 0)
    const shift = 1 - Math.pow(1 / Math.max(1, magnification), 1.38),
      mx = isTall ? 500 : 836,
      my = frameH / 2
    const angle = opticsAt(sec).tilt
    const maxX = mx * (1.017 - (1 + (Math.abs(angle) * my) / mx) / magnification)
    const maxY = my * (1.017 - (1 + (Math.abs(angle) * mx) / my) / magnification)
    gl.uniform4f(U.lens, rail(X * shift, maxX), Math.max(-maxY, Math.min(Y * shift, maxY)), magnification, angle)
    gl.uniform2f(U.port, factor, frameH)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, macro)
    gl.uniform1i(U.detail, 5)
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, mobile)
    gl.uniform1i(U.vertical, 6)
    const step = (start, end, k = 0) => {
      const t = clamp((p - start) / (end - start))
      return (
        (1 - t) * (1 - t) * (1 + 2 * t + k * t * t) +
        (end === 0.746 ? 0.54 : end === 0.686 ? 0.28 : end === 0.865 ? 0.33 : 0) * t * t * t * (1 - t)
      )
    }
    const spring = (end) => {
      let t = clamp((p - end) / (end < 0.62 ? 0.084 : 0.116))
      return Math.sin(PI * t * 1.72) * Math.exp(-3.52 * t) * (1 - t)
    }
    const shell = step(0.005, 0.454, 1.42),
      rear = step(0.11, 0.59, -0.33),
      backrest = step(0.168, 0.686, 1.04),
      seatpad = step(0.262, 0.746, 1.6),
      arm = step(0.327, 0.807, 0.64),
      neck = step(0.467, 0.865, 0.87),
      all = step(0.47, 0.977)
    gl.uniform3f(U.phases, rear, arm, neck)
    ;['leather', 'seatTex', 'spineTex', 'armTex'].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE1 + i)
      gl.bindTexture(gl.TEXTURE_2D, parts[[4, 4, 3, 5][i]].tex)
      gl.uniform1i(U[name], 1 + i)
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.viewport(0, 0, cv.width, cv.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform4f(U.state, shell, seatpad, backrest, arm)
    function render(i, dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0, press = 0, alpha = 1) {
      let part = parts[i]
      gl.bindVertexArray(part.vao)
      gl.bindTexture(gl.TEXTURE_2D, part.tex)
      gl.uniform1i(U.index, i)
      gl.uniform2fv(U.center, part.origin)
      gl.uniform3f(U.move, dx, dy, dz)
      gl.uniform3f(U.turn, rx, ry, rz)
      gl.uniform1f(U.compress, press)
      gl.uniform1f(U.strength, alpha)
      const e = smooth([0, 0, rear, backrest, seatpad, arm, neck, 0, 0][i] / 0.16)
      if (part.side && e > 0) {
        gl.uniform1f(U.edge, e)
        gl.bindVertexArray(part.side.vao)
        gl.drawElements(gl.TRIANGLES, part.side.count, gl.UNSIGNED_SHORT, 0)
        gl.bindVertexArray(part.vao)
      }
      gl.uniform1f(U.edge, 0)
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_SHORT, 0)
    }
    gl.uniform3f(U.cam, -12 * (1 - all), -9 * (1 - all), 1 + 0.048 * (1 - all))
    gl.uniform4f(U.state, shell, seatpad, backrest, all)
    render(7)
    gl.uniform4f(U.state, shell, seatpad, backrest, arm)
    const zoom = 1 - 0.248 * all
    gl.uniform3f(U.cam, -41 * all, 105 * all, zoom)
    render(0)
    render(1, -6 * shell, -118 * shell + 3 * spring(0.454), -29 * shell, -0.055 * shell, 0.094 * shell, 0.023 * shell)
    render(
      2,
      -376 * rear - 51 * Math.sin(PI * rear),
      -358 * rear + 4 * spring(0.59),
      -134 * rear,
      0.086 * rear,
      -0.105 * rear,
      -0.089 * rear,
      0.032 * spring(0.59),
    )
    render(
      3,
      -298 * backrest,
      -305 * backrest - 30 * Math.sin(PI * backrest) + 6 * spring(0.686),
      34 * backrest,
      -0.122 * backrest,
      -0.147 * backrest,
      0.066 * backrest,
      0.026 * spring(0.686),
    )
    render(
      4,
      -534 * seatpad,
      -146 * seatpad - 48 * Math.sin(PI * seatpad) + 6 * spring(0.746),
      133 * seatpad,
      -0.174 * seatpad,
      0.139 * seatpad,
      -0.075 * seatpad,
      0.042 * spring(0.746),
    )
    render(8, -6 * shell, -118 * shell + 3 * spring(0.454), -29 * shell, -0.055 * shell, 0.094 * shell, 0.023 * shell)
    render(
      5,
      411 * arm,
      -259 * arm - 61 * Math.sin(PI * arm) + 4 * spring(0.807),
      97 * arm,
      0.178 * arm,
      0.102 * arm,
      0.078 * arm,
      0.042 * spring(0.807),
    )
    render(
      6,
      135 * neck * neck,
      -277 * neck + 4 * spring(0.865),
      -51 * neck,
      0.04 * neck,
      -0.097 * neck,
      0.051 * neck,
      0.023 * spring(0.865),
    )
  }

  // Merceğin önünden geçen örgü bağcık
  let threadProgram, web, macro, mobile, threadUniforms
  function textureOf(pic) {
    let tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
    return tex
  }
  function rail(x, limit) {
    const k = Math.max(1, limit * 0.22),
      d = Math.max(0, k - Math.abs(x - limit))
    return Math.min(x, limit) - (d * d) / (4 * k)
  }
  function opticsAt(t) {
    const phase = (a, b) => smooth((t - a) / (b - a))
    const u = clamp((t - 8.985) / 1.115)
    const travel = u * u * (3 - 2 * u)
    const weight = phase(9.16, 10.1)
    const mag = Math.exp(3.44 * (1 - 0.25 * travel - 0.75 * weight))
    const pan = phase(8.84, 9.83)
    const tilt = 0.064 * (1 - phase(9.01, 9.65)) - 0.017 * Math.sin(PI * phase(9.24, 10.08))
    return { mag, pan, tilt }
  }
  function seamTip(t) {
    let u = clamp((t - 9.088) / 0.54)
    return 365 + 1090 * (u * 0.65 + 0.35 * u * u * (3 - 2 * u))
  }
  function traceSeam(sec, W, H) {
    const tall = W === 1000
    const factor = tall ? 0.61 : 1,
      progress = opticsAt(sec).pan
    const mag = opticsAt(sec).mag
    function spin(a, b, r) {
      return [a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r)]
    }
    function proj(x, y, z = 18) {
      let X = x - 1200,
        Y = y - 453,
        Z = z
      ;[X, Z] = spin(X, Z, 0.102)
      ;[Y, Z] = spin(Y, Z, 0.178)
      ;[X, Y] = spin(X, Y, 0.078)
      let r = (2600 - z) / (2600 - Z - 97)
      return [((X + 775) * r * 0.752 - 41) * factor + (tall ? -5 : 0), ((Y - 276.5) * r * 0.752 + 105) * factor + (tall ? 0.108 * H : 0)]
    }
    let x = 1112 + 97 * progress,
      [a, b] = proj(x, 433 + 17 * Math.exp((1147 - x) / 39))
    let angle = opticsAt(sec).tilt
    let shift = 1 - Math.pow(1 / mag, 1.38)
    a = rail(a * shift, W * 0.5 * (1.017 - (1 + (Math.abs(angle) * H) / W) / mag))
    let lim = H * 0.5 * (1.017 - (1 + (Math.abs(angle) * W) / H) / mag)
    b = Math.min(lim, Math.max(-lim, b * shift))
    let xs = [40, 58, 79, 103, 130, 157, 186, 215, 245, 275, 307, 336, 365, 392, 420],
      ys = [230, 202, 175, 151, 129, 112, 99, 90, 84, 81, 78, 76, 74, 73, 72]
    const pt = (u) => {
      let i = 0
      while (i < xs.length - 2 && xs[i + 1] < u) i++
      let v = 4 * (ys[i] + ((ys[i + 1] - ys[i]) * (u - xs[i])) / (xs[i + 1] - xs[i]))
      let X = 1147 + (u * 4 - 745) / 9.4,
        Y = 433 + 17 * Math.exp((1147 - X) / 39) + (v - 282 - 116 * Math.exp((745 - 4 * u) / 330)) / 9.4
      let [xx, yy] = proj(X, Y, 23)
      return spin((xx - a) * mag, (yy - b) * mag, angle)
    }
    let ysamp = new Float32Array(25)
    for (let i = 0; i <= 24; i++) {
      let l = 55,
        h = 440,
        target = (i / 24 - 0.5) * 1.24 * W
      for (let j = 0; j < 14; j++) {
        let m = (l + h) / 2
        if (pt(m)[0] < target) l = m
        else h = m
      }
      ysamp[i] = pt((l + h) / 2)[1]
    }
    return [ysamp, mag * factor * 0.752 * 1.88, pt(seamTip(sec) * 0.25)[0]]
  }
  function loom() {
    threadProgram = gl.createProgram()
    for (let [type, body] of [
      [
        gl.VERTEX_SHADER,
        `
 uniform vec4 screen;uniform vec4 motion;
 out vec3 weaveCoord;out float hide,warm;uniform vec3 settle;uniform float clockS;uniform int passID;uniform float guide[25];
 void main(){
 int i=gl_VertexID/2;float band=float(gl_InstanceID+gl_VertexID%2)/40.;
 float phi=(band-.5)*3.14159,u=float(i)/164.-.5;
 float thickness=motion.x;
 float l=u*screen.x*2.4;
 float winding=motion.y;
 float slope=.09-.411*smoothstep(0.,1.,motion.w);
 float curvature=(l/screen.x)*(l/screen.x)*screen.x*(-.096+.22*motion.w)+max(-l/screen.x-.24,0.)*max(-l/screen.x-.24,0.)*screen.x*1.45*(1.-motion.w);
 float d=thickness*(1.-.12*u*u);
 float z=cos(phi)*d*.23-d*.08*u*u;
 float bias=1./(1.-z/(screen.x*2.65));
 float lock=settle.x;
 float L=l*cos(slope)-curvature*sin(slope);
 float Y=l*sin(slope)+curvature*cos(slope);
 float b=(L/screen.x+.62)*24./1.24;
 int j=int(clamp(floor(b),0.,23.));
 float seam=mix(guide[j],guide[j+1],clamp(b-float(j),0.,1.));
 float side=L/screen.x;
 float glide=smoothstep(8.958,9.173,clockS-.035*side);
 float phase=(L-settle.y)/max(1.,settle.z);
 if(passID==0){
  vec2 q=mat2(cos(slope),sin(slope),-sin(slope),cos(slope))*vec2(l,curvature+sin(phi)*d*.5)*bias;
  q.y+=glide*(screen.y*.81+thickness*.65);
  q.x-=glide*.066*screen.x;
  gl_Position=vec4((q+screen.zw)/screen.xy*vec2(2.,-2.),0.,1.);
  weaveCoord=vec3(.52+l/(max(1.,thickness)*5.09)+motion.z,(.501+.277*sin(phi)),cos(phi));
  hide=0.;warm=0.;
 }else{
  float follow=smoothstep(8.91,9.107,clockS-.038*side);
  float unlay=smoothstep(8.864,9.055,clockS-.107*side);
  float flex=sin(3.14159*follow);
  float size=settle.z;
  float start=Y-screen.x*(.033+.23*side)+screen.x*(.061*side*side+.014*sin(side*9.));
  float center=mix(start,seam-.035*size,follow)-flex*.045*screen.x;
  float radius=mix(.019*screen.x,.414*size,follow);
  float dist=sin(phi);
  float threadY=center+dist*radius;
  gl_Position=vec4((vec2(L,threadY)+screen.zw)/screen.xy*vec2(2.,-2.),0.,1.);
  float twist=L/(screen.x*.205)+.088*dist-.34*follow;
  weaveCoord=vec3(.4+twist*.42,.51+.155*dist,cos(phi));
  hide=1.-unlay*(1.-smoothstep(9.031,9.126,clockS-.06*side));
  warm=.05+.82*follow;
 }
 }`,
      ],
      [
        gl.FRAGMENT_SHADER,
        `
 precision highp float;uniform sampler2D cotton;uniform vec4 motion;in vec3 weaveCoord;in float hide,warm;out vec4 color;
 void main(){
 vec3 yarn=texture(cotton,weaveCoord.xy).rgb;
 float r=weaveCoord.z;
 vec3 tint=mix(vec3(.94,.84,.69),vec3(.715,.535,.397),motion.y);
 vec3 tone=mix(tint,vec3(.71,.445,.238),warm);float silk=.64+.38*r+.08*pow(r,9.)+.075*cos(weaveCoord.x*46.+weaveCoord.y*10.);color=vec4(yarn*tone*mix(.68+.32*r,silk,warm),1.)*(1.-hide);
 }`,
      ],
    ]) {
      const sh = gl.createShader(type)
      gl.shaderSource(sh, '#version 300 es\n' + body)
      gl.compileShader(sh)

      gl.attachShader(threadProgram, sh)
    }
    gl.linkProgram(threadProgram)
  }
  function lace(sec, w, h, W0, H0, dx, dy, d) {
    threadUniforms ??= Object.fromEntries(
      ['screen', 'motion', 'guide[0]', 'settle', 'clockS', 'passID'].map((name) => [name, gl.getUniformLocation(threadProgram, name)]),
    )
    if (cv.width !== w || cv.height !== h) {
      cv.width = w
      cv.height = h
    }
    gl.viewport(0, 0, w, h)
    gl.useProgram(threadProgram)
    gl.bindVertexArray(null)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, web)
    const T = (a, b) => smooth((sec - a) / (b - a))
    gl.uniform4f(threadUniforms['screen'], W0, H0, dx, dy)
    gl.uniform4f(threadUniforms['motion'], d, T(8.762, 9.148), -0.084 * T(8.65, 9.31), T(8.706, 8.983))
    const [guide, width, tipX] = traceSeam(sec, W0, H0)
    gl.uniform1fv(threadUniforms['guide[0]'], guide)
    gl.uniform3f(threadUniforms['settle'], T(8.95, 9.58), tipX, width)
    gl.uniform1f(threadUniforms['clockS'], sec)
    gl.uniform1i(threadUniforms['passID'], 0)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 330, 40)
    gl.useProgram(program)
    return cv
  }

  async function init(a) {
    img = a.slice(12, 16)
    web = textureOf(a[10])
    mobile = textureOf(a[16])
    macro = textureOf(a[17])
    loom()
    parts = []
    for (const make of [
      () => build(0, 0, base, [966, 743], 6),
      () => build(1, 2, tub, [936, 530], 16),
      () => build(2, 0, far, [747, 429], 42),
      () => build(3, 0, back, [1140, 380], 66),
      () => build(4, 0, seat, [808, 613], 59),
      () => build(5, 0, near, [1200, 453], 23),
      () => build(6, 0, head, [1214, 170], 36),
      () => build(7, 1, 'M0 0H1672V941H0Z', [836, 470], 0),
      () => build(8, 0, rim, [936, 530], 16),
    ]) {
      if (!alive()) return
      parts.push(make())
      await idle()
    }
    if (!alive()) return
    bindPrograms()
    if (gl.getError() !== gl.NO_ERROR) throw Error('texture')
    img = null
    k = null
  }
  async function flushPrime() {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!sync) return
    gl.flush()
    const until = performance.now() + 300
    try {
      while (alive() && performance.now() < until && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED)
        await new Promise((resolve) => setTimeout(resolve, 6))
    } finally {
      gl.deleteSync(sync)
    }
  }
  return {
    init,
    lace,
    flushPrime,
    room(p, t, w, h, v) {
      draw(p, t, w, h, v)
      return cv
    },
  }
}
// Bağcık oturunca ayakkabı sabittir: yüzeyi yalnız yakınlaşma için saklanır. Boyut değişince ya da geri sarınca yeniden çizilir.
let shoePlate
function settledShoe(W, H) {
  if (!shoePlate || shoePlate.W !== W || shoePlate.H !== H) {
    const surface = document.createElement('canvas')
    const scale = lite ? 1 : 1.25
    surface.width = Math.ceil(W * scale)
    surface.height = Math.ceil(H * scale)
    const context = surface.getContext('2d')
    if (!context) {
      runShoe(8.26)
      return
    }
    const prev = c
    try {
      c = context
      c.scale(surface.width / W, surface.height / H)
      runShoe(8.26)
    } finally {
      c = prev
    }
    shoePlate = { surface, W, H }
  }
  c.drawImage(shoePlate.surface, 0, 0, W, H)
}
function stitched(sec) {
  const T = (a, b) => ease((sec - a) / (b - a)),
    ww = portrait ? 1000 : 1672,
    hh = frameH
  const mid = 8.99,
    arrival = sec >= mid
  const slide = 0.69 * T(8.215, 9.045) + 0.31 * T(8.385, 9.005),
    lift = T(8.55, 9.02),
    cover = T(8.825, 9.003)
  let dx = 0,
    dy = 0
  c.save()
  c.fillStyle = '#392317'
  c.fillRect(0, 0, ww, hh)
  if (!arrival) {
    const sc = portrait ? 0.766 * Math.min(1, hh / 1600) + 0.05 : 0.904
    const fx = (portrait ? 493 : 1048) + (1024 - 805) * sc,
      fy = hh * (portrait ? 0.585 : 0.525) + (789 - 492) * sc
    const zoom = Math.exp(2.38 * slide)
    dx = (fx - ww / 2) * (1 - slide)
    dy = (fy - hh / 2) * (1 - slide)
    const cx = fx - ww / 2,
      cy = fy - hh / 2
    const zX = Math.max(-ww * 0.5 * (zoom - 1), Math.min(ww * 0.5 * (zoom - 1), dx - cx * zoom))
    const zY = Math.max(-hh * 0.5 * (zoom - 1), Math.min(hh * 0.5 * (zoom - 1), dy - cy * zoom))
    dx = cx * zoom + zX
    dy = cy * zoom + zY
    c.save()
    c.translate(ww / 2 + zX, hh / 2 + zY)
    c.scale(zoom, zoom)
    c.translate(-ww / 2, -hh / 2)
    if (sec >= 8.25) settledShoe(ww, hh)
    else runShoe(sec)
    c.restore()
    if (lift > 0) soften(10 * T(8.625, 8.846))
  } else {
    const q = clamp((sec - 9.32) / 2.64)
    const room = atelier.room(q, sec, cv.width, cv.height, portrait)
    const crop = portrait ? 1 + 1.92 * (1 - T(9.24, 9.97)) : 1
    c.drawImage(room, (ww * (1 - crop)) / 2, (hh * (1 - crop)) / 2, ww * crop, hh * crop)
    if (sec < 9.222) soften(7 * (1 - T(8.99, 9.154)))
    const opacity = T(11.21, 11.55) * (1 - T(11.95, 12.13))
    if (opacity > 0) cornerText(opacity)
  }
  if (sec > 8.71 && sec < 9.31) {
    let d = (portrait ? 28 : 34) * Math.exp(2.38 * slide) * (1 + 0.38 * lift) + cover * (portrait ? hh * 0.99 : 1110)
    const shot = atelier.lace(sec, cv.width, cv.height, ww, hh, dx, dy, d)
    c.save()
    c.globalAlpha = T(8.753, 8.844)
    const fuzz = ((1.4 + T(8.836, 8.991) * 10.6 + T(9.024, 9.155) * 3.4) * cv.width) / ww

    if (arrival) {
      let soft = T(8.99, 9.117) * (1 - T(9.15, 9.24))
      c.shadowBlur = soft * cv.width * 0.004
      c.shadowColor = '#200b02bd'
      c.shadowOffsetY = soft * cv.width * 0.005
    }
    if (fuzz > 0.5) blurred(c, shot, 0, 0, ww, hh, fuzz, cv.width)
    else c.drawImage(shot, 0, 0, ww, hh)
    c.restore()
  }
  c.restore()
}
let frost
function soften(r) {
  if (r < 0.5) return
  if (!frost) frost = document.createElement('canvas')
  const w = Math.ceil(cv.width / 2),
    h = Math.ceil(cv.height / 2)
  if (frost.width !== w || frost.height !== h) {
    frost.width = w
    frost.height = h
  }
  frost.getContext('2d').drawImage(cv, 0, 0, w, h)
  c.save()
  c.setTransform(1, 0, 0, 1, 0, 0)
  blurred(c, frost, -2, -2, cv.width + 4, cv.height + 4, (r * cv.width) / (portrait ? 1000 : 1672))
  c.restore()
}
function cornerText(opacity) {
  c.save()
  c.globalAlpha = opacity
  c.fillStyle = '#fff8ea'
  c.shadowColor = '#160e0677'
  c.shadowBlur = 14
  c.letterSpacing = '-3px'
  if (portrait) {
    c.font = '600 91px ' + FONT
    c.fillText('Senin', 111, frameH * 0.226 + 22 * (1 - opacity))
    const x = 111 + c.measureText('Senin').width + 24
    c.font = 'italic 300 95px ' + FONT
    c.fillText('köşen.', x, frameH * 0.226 + 26 * (1 - opacity))
  } else {
    c.font = '600 88px ' + FONT
    c.fillText('Senin', 387, 196 + 17 * (1 - opacity))
    c.font = 'italic 300 96px ' + FONT
    c.fillText('köşen.', 385, 282 + 25 * (1 - opacity))
  }
  c.restore()
}

const wordmark = $('header img')
let rackPlate

let cleanLast = false
/** Kapanışta site çağırır: logonun ekrandaki yeri. Son kare logosuz çizilir, logoyu site uçurur. */
window.filmLanding = () => {
  if (!alive() || pos !== 1) return null
  const b = cv.getBoundingClientRect(),
    W = portrait ? 1000 : 1672,
    w = portrait ? 625 : 544,
    h = (w * 120) / 463,
    y = frameH * (portrait ? 0.395 : 0.48) - (h + (portrait ? 67 : 58)) * 0.5
  const tag = document.createElement('canvas')
  tag.width = cv.width
  tag.height = cv.height
  Object.assign(tag.style, {
    position: 'absolute',
    left: b.left + 'px',
    top: b.top + 'px',
    width: b.width + 'px',
    height: b.height + 'px',
    pointerEvents: 'none',
  })
  const ctx = tag.getContext('2d')
  ctx.scale(cv.width / W, cv.height / frameH)
  ctx.font = '400 ' + (portrait ? 46 : 38) + 'px ' + FONT
  ctx.fillStyle = '#fff1de'
  ctx.textAlign = 'center'
  ctx.fillText('Bir hayattan diğerine.', W / 2, y + h + (portrait ? 67 : 58))
  cleanLast = true
  draw(1)
  stage.inert = true
  for (const el of stage.querySelectorAll('header,#enter,#line')) {
    el.style.opacity = 0
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 125 })
  }
  return { left: b.left + (b.width * (W - w)) / 2 / W, top: b.top + (b.height * y) / frameH, width: (b.width * w) / W, tag }
}
function signature(sec, preview) {
  const cv = preview || c.canvas
  const t = ease((sec - 11.78) / 0.83)
  const opacity = String(1 - ease((sec - 11.73) / 0.33))
  if (!preview && wordmark.style.opacity !== opacity) wordmark.style.opacity = opacity
  if (!t) return
  const W = portrait ? 1000 : 1672,
    H = frameH,
    w = portrait ? 625 : 544,
    h = (w * 120) / 463
  const x = (W - w) / 2,
    y = H * (portrait ? 0.395 : 0.48) - (h + (portrait ? 67 : 58)) * 0.5
  c.save()
  const focus = ease((sec - 11.91) / 0.76)
  if (focus > 0) {
    const w = cv.width,
      h = cv.height,
      pad = Math.ceil(w * (portrait ? 0.085 : 0.042))
    if (!rackPlate) rackPlate = document.createElement('canvas')
    if (rackPlate.width !== w + 2 * pad || rackPlate.height !== h + 2 * pad) {
      rackPlate.width = w + 2 * pad
      rackPlate.height = h + 2 * pad
    }
    const g = rackPlate.getContext('2d')
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        g.setTransform(i ? -1 : 1, 0, 0, j ? -1 : 1, pad + (i > 0 ? 2 * w : 0), pad + (j > 0 ? 2 * h : 0))
        g.drawImage(cv, 0, 0)
      }
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    blurred(c, rackPlate, -pad, -pad, rackPlate.width, rackPlate.height, Math.max(0.01, w * (portrait ? 0.02 : 0.0105) * focus))
    c.restore()
    c.fillStyle = '#24150c'
    c.globalAlpha = 0.18 * focus
    c.fillRect(0, 0, W, H)
  }
  const shade = c.createRadialGradient(W * 0.5, y + h * 0.8, 0, W * 0.5, y + h * 0.8, portrait ? 910 : 1080)
  shade.addColorStop(0, 'rgba(19,12,7,.49)')
  shade.addColorStop(0.55, 'rgba(31,19,11,.31)')
  shade.addColorStop(1, 'rgba(26,16,9,0)')
  c.fillStyle = shade
  c.globalAlpha = t
  c.fillRect(0, 0, W, H)
  let a = ease((sec - 12.055) / 0.505),
    b = ease((sec - 12.215) / 0.395)
  const sun = c.createLinearGradient(0, H * 0.78, W, H * 0.23)
  const at = 0.82 - 0.48 * t
  sun.addColorStop(0, '#ffdb9c00')
  sun.addColorStop(at - 0.24, '#ffdb9c00')
  sun.addColorStop(at, '#ffdb9c33')
  sun.addColorStop(at + 0.18, '#ffdb9c00')
  c.globalAlpha = Math.sin(t * pi) * 0.7
  c.globalCompositeOperation = 'screen'
  c.fillStyle = sun
  c.fillRect(0, 0, W, H)
  c.globalCompositeOperation = 'source-over'
  c.shadowColor = '#180d06a0'
  c.shadowBlur = (5 * cv.width) / W
  if (cleanLast) {
    c.restore()
    return
  }
  c.globalAlpha = a
  c.drawImage(wordmark, x, y + 7 * (1 - a), w, h)
  c.globalAlpha = b
  c.letterSpacing = '0px'
  c.font = '400 ' + (portrait ? 46 : 38) + 'px ' + FONT
  c.fillStyle = '#fff1de'
  c.textAlign = 'center'
  c.fillText('Bir hayattan diğerine.', x + w * 0.5, y + h + (portrait ? 67 : 58) + 6 * (1 - b))
  c.restore()
}
function draw(p) {
  try {
    renderFilm(p)
  } catch {
    fail()
  }
}
function renderFilm(p) {
  if (!ready) return
  p = Math.round(p * 100000) / 100000
  const sec = motionAt(p * duration),
    t = beats(sec, middle),
    id = +(t >= 0.835)
  if (active !== id) {
    if (active >= 0) optics[active] = { softRoom, probe, grainTile }
    active = id
    ;[src, bg, unit] = frames.slice(id * 4, id * 4 + 3)
    ;({ softRoom, probe, grainTile } = optics[id])
  }

  c.setTransform(cv.width / (portrait ? 1000 : 1672), 0, 0, cv.height / frameH, 0, 0)
  filmTime = sec
  if (sec >= 8.19) stitched(sec)
  else if (id) handover(sec, beats(sec, closing), t)
  else phones(beats(sec, opening), t)
  signature(sec)
  drawEdges(cv, frameW, edges)
  line.style.transform = 'scaleX(' + p + ')'
  const pct = Math.round(p * 100)
  if (pct !== lastPct) {
    cv.setAttribute('aria-valuenow', pct)
    lastPct = pct
  }
  const label =
    sec < 0.875
      ? 'Kulaklığın parçaları'
      : sec < 1.83
        ? 'Senin ritmin.'
        : sec < 3.88
          ? 'Ritimden zamana'
          : sec < 4.86
            ? 'Saatin parçaları'
            : sec < 5.58
              ? 'Senin zamanın.'
              : sec < 7.64
                ? 'Ayakkabının parçaları'
                : sec < 8.18
                  ? 'Senin adımın.'
                  : sec < 9.95
                    ? 'Bağcıktan dikişe'
                    : sec < 11.38
                      ? 'Koltuğun parçaları'
                      : sec < 12.22
                        ? 'Senin köşen.'
                        : 'Sepotto. Bir hayattan diğerine.'
  if (label !== lastLabel) {
    cv.setAttribute('aria-valuetext', label)
    lastLabel = label
  }
}
let lastLabel = '',
  lastPct = -1
/** Sayfadaki kapak fotoğrafının karesi: kulaklık birleşik. Film buradan açılıp başa, parçalarına ayrılmış hâle döner. */
const COVER = 0.105
let pos = COVER,
  goal = COVER,
  raf = 0,
  last = 0
/** Filmin tamamı kaç piksel kaydırma: farede ~36 tık, telefonda ~4,5 ekran */
const WHEEL = 4200,
  SCREENS = 4.5
/** Kaydırmayı izleme hızı (1/sn): farede tıklar yumuşayıp birleşir, parmakta film ele yapışır */
const GLIDE = 6.5,
  HELD = 16
/** En yüksek hız (filmin oranı / sn): ne kadar hızlı kaydırılırsa kaydırılsın her sahne görünür; geri giderken daha serbest */
const FASTEST = 0.12,
  FASTEST_BACK = 0.35
/** Hızlı kaydırmanın biriktirebileceği yol: kullanıcı durunca film de çok geçmeden durur */
const LEAD = 0.08
/** Kaynak saniyesinin filmdeki yeri */
function placeOf(sec) {
  let a = 0,
    b = 1
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2
    if (motionAt(m * duration) < sec) a = m
    else b = m
  }
  return a
}
/**
 * Duraklar: ritmin / zamanın / adımın / köşen yazıları tam görünürken film ilk geçişte kısa bir nefes durur. Sıradaki sahne en geç
 * orada hazırlanır (prepare), sonraki kısım takılmadan akar.
 */
const STOPS = [1.66, 5.42, 8.08, 11.6].map(placeOf),
  PAUSE = 700
/** `gate`: önündeki durak, `prepared`: hazır sahne bölümü sayısı */
let gate = 0,
  prepared = 0,
  held = 0,
  wish = COVER,
  lastInput = 0,
  hurry = false,
  opened = false,
  eager = false
async function pause() {
  const mine = gate
  held = performance.now()
  while (alive()) {
    const spent = performance.now() - held,
      ok = prepared > mine
    if (ok && (hurry || spent >= PAUSE)) break
    dialog.toggleAttribute('data-waiting', !ok && spent > 2200 && !raf)
    await new Promise((done) => setTimeout(done, 40))
  }
  dialog.removeAttribute('data-waiting')
  if (!alive()) return
  gate++
  held = 0
  // Kaydırmayı bırakmış kullanıcının filmi kendiliğinden ilerlemez
  if (wish > goal && (hurry || performance.now() - lastInput < 350)) go(wish, pace)
  else {
    wish = goal
    if (!raf) resize(1)
  }
}
let pace = GLIDE,
  arrived = 0,
  extra = 0,
  slow = 0,
  drag,
  moving = 1,
  rest

/** Hareket sürerken kareler yetişmiyorsa çözünürlük bir kademe iner (keskinlikten önce akıcılık); durunca tam keskinliğe döner */
function measure(dt) {
  slow = dt > 0.026 ? slow + 1 : Math.max(0, slow - 1)
  if (slow > 10 && moving > 0.6) {
    moving *= 0.8
    slow = 0
    resize(moving)
  }
}
function tick() {
  const now = performance.now(),
    dt = (now - last) / 1000
  last = now
  if (dt < 0.2) measure(dt)
  const time = Math.min(Math.max(dt, 0.001), 0.05),
    step = (goal - pos) * (1 - Math.exp(-time * pace))
  pos += opened && !hurry ? Math.max(-FASTEST_BACK * time, Math.min(FASTEST * time, step)) : step
  if (Math.abs(goal - pos) < 0.0004) pos = goal
  if (!opened && pos < 0.004) {
    opened = true
    if (eager) scroll(LEAD)
  }
  if (!held && gate < STOPS.length && pos > STOPS[gate] - 0.004) void pause()
  if (pos < 0.05 || pos > 0.2) atCover = false
  draw(pos)
  if (pos === 1 && !arrived) {
    arrived = now
    extra = 0
    enter.hidden = false
  }
  raf = alive() && pos !== goal ? requestAnimationFrame(tick) : 0
  // Kısa durakta çözünürlük değişmez: yüzeyi yeniden kurmak çıkışta kare kaçırtır
  if (!raf && quality < 1 && !held) rest = setTimeout(() => resize(1), 250)
}
function resize(to) {
  if (alive() && quality !== to) {
    quality = to
    layout()
  }
}
function go(to, speed = GLIDE) {
  if (state !== 'active') return
  wish = clamp(to)
  goal = Math.min(STOPS[gate] ?? 1, wish)
  pace = speed
  if (goal < 1 && arrived) {
    arrived = 0
    enter.hidden = true
  }
  if (!raf && pos !== goal) {
    clearTimeout(rest)
    resize(moving)
    last = performance.now()
    slow = 0
    raf = requestAnimationFrame(tick)
  }
}
/** Kaydırma: `by` filmin oranı. Yön değişince birikmiş yol atılır; film bitince kaydırmayı sürdüren siteye geçer. */
function scroll(by, speed) {
  if (state !== 'active' || !by) return
  lastInput = performance.now()
  hurry = false
  // Açılış (kulaklığın parçalarına ayrılması) yarıda kesilmez; bu sırada kaydıran, bitince ilerler
  if (!opened) {
    eager = by > 0
    return
  }
  hint.dataset.gone = ''
  if (by > 0 && goal === 1) {
    extra = arrived && performance.now() - arrived > 500 ? extra + by : 0
    if (extra > 0.05) tell('continue')
    return
  }
  go(Math.min(pos + LEAD, (Math.sign(by) === Math.sign(goal - pos) ? goal : pos) + by), speed)
}
window.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.metaKey) return
    // Tekerlek arkadaki sayfaya geçmesin
    e.preventDefault()
    const v = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 480 : 1)
    scroll(Math.max(-160, Math.min(160, v)) / WHEEL)
  },
  { passive: false },
)
// Parmakla ya da fareyle tutup sürüklemek: yukarı ve sola ileri. Bırakınca hızıyla biraz daha gider.
cv.onpointerdown = (e) => {
  if (e.isPrimary) {
    cv.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, speed: 0 }
  }
}
cv.onpointermove = (e) => {
  if (!drag || !e.isPrimary) return
  const dx = drag.x - e.clientX,
    dy = drag.y - e.clientY,
    by = (Math.abs(dx) > Math.abs(dy) ? dx : dy) / (innerHeight * SCREENS),
    dt = Math.max(1, e.timeStamp - drag.t)
  drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, speed: drag.speed * 0.6 + (by / dt) * 0.4 }
  scroll(by, HELD)
}
cv.onlostpointercapture = (e) => {
  if (drag && e.timeStamp - drag.t < 80 && Math.abs(drag.speed) > 0.00004) scroll(drag.speed * 320)
  drag = null
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    leave('skip')
    return
  }
  if (e.target === enter) return
  document.documentElement.dataset.keys = ''
  const step = { ArrowDown: 0.03, ArrowRight: 0.03, PageDown: 0.1, ' ': 0.1, ArrowUp: -0.03, ArrowLeft: -0.03, PageUp: -0.1 }[e.key]
  if (step) scroll(e.key === ' ' && e.shiftKey ? -step : step)
  else if (e.key === 'Home' || e.key === 'End') {
    hint.dataset.gone = ''
    opened = hurry = true
    go(e.key === 'End' ? 1 : 0)
  } else return
  e.preventDefault()
})
enter.onclick = () => tell('continue')
const sizes = [
  [1672, 941],
  [1672, 941],
  [1254, 1254],
  [120, 120],
  [1672, 941],
  [1672, 941],
  [1254, 1254],
  [1672, 941],
  [1672, 941],
  [1672, 941],
  [2172, 724],
  [1774, 887],
  [1672, 941],
  [1672, 941],
  [1672, 941],
  [1672, 941],
  [841, 1870],
  [1672, 941],
]
/** 3 boş (eski sürümdeki marka görseli); 6 ve 9'un telefon kopyası yok, büyüğü kullanılır */
const ORDER = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]
async function picture(i) {
  const im = new Image()
  im.decoding = 'async'
  im.src = PICTURES['./images/' + (lite && i !== 6 && i !== 9 ? 'm' : 'd') + i + '.webp']
  await im.decode()
  if (!alive()) return
  ;[im.baseWidth, im.baseHeight] = sizes[i]
  frames[i] = im
  progressTimer()
}
/** Sitedeki ince yükleme çizgisi (../intro.css): açılışta ilk üç görsel, duraklarda sıradaki sahne */
function progress(done) {
  dialog.style.setProperty('--done', done)
}
/** Dörder dörder iner: yavaş bağlantıda da görseller art arda tamamlanır, ilerleme görünür */
async function pictures(opened) {
  const queue = [...ORDER]
  let done = 0
  await Promise.all(
    [0, 1, 2, 3].map(async () => {
      while (queue.length && alive()) {
        await picture(queue.shift())
        done++
        if (!ready) progress(Math.min(1, done / 3))
        if (frames[0] && frames[1] && frames[2]) opened()
      }
    }),
  )
}
const frame = () => new Promise((done) => requestAnimationFrame(done))
/** Film dururken ve ekran kartının sırası boşken döner: ağır hazırlık adımları hareketin ortasına denk gelmez */
async function idle(calm = 2) {
  let last = await frame()
  for (let n = 0; n < calm && alive();) {
    const now = await frame()
    // Site filmi kapatıyor: yeni iş başlatılmaz, kapanış hareketi takılmasın
    if (dialog.hasAttribute('data-closing')) {
      n = 0
      last = now
      continue
    }
    n = now - last > 40 || (raf && Math.abs(goal - pos) > 0.004) ? 0 : n + 1
    last = now
  }
}
/** Bir sahneyi görünmeyen yüzeye bir kez çizer: ekran kartı çizim programlarını hazırlar, sahne ilk gösterimde takılmaz */
function rehearse(ctx, scene) {
  const { width: w, height: h } = ctx.canvas,
    keep = { src, bg, unit, softRoom, probe, grainTile, c, filmTime, orbit }
  try {
    c = ctx
    c.setTransform(w / (portrait ? 1000 : 1672), 0, 0, h / frameH, 0, 0)
    scene()
  } finally {
    ;({ src, bg, unit, softRoom, probe, grainTile, c, filmTime, orbit } = keep)
  }
}
function headphones(sec) {
  const cover = atCover
  atCover = false
  filmTime = motionAt(sec)
  phones(beats(filmTime, opening), beats(filmTime, middle))
  atCover = cover
}
/** Kulaklıktan sonraki sahneler, duraklarla aynı sırada (STOPS): saat, ayakkabı, koltuk, kapanış. Ekran dururken küçük adımlarla */
async function prepare(ctx, type) {
  const { width: w, height: h } = ctx.canvas,
    W = portrait ? 1000 : 1672,
    H = frameH
  const second = (sec, scene) => () => {
    ;[src, bg, unit] = frames.slice(4, 7)
    ;({ softRoom = softRoom, probe = probe, grainTile = grainTile } = optics[1])
    filmTime = sec
    scene()
  }
  const parts = [
    {
      last: 10,
      scenes: [
        // Kayışın bulanıklık kademeleri (hideStrap)
        second(3, () => {
          for (let j = 1; j <= 6; j++) hideStrap(j / 6)
        }),
        ...[1.9, 2.15, 2.318, 2.42].map((sec) => () => headphones(sec)),
        () => {
          ;[src, bg, unit] = frames.slice(4, 7)
          softRoom = soft()
          probeRoom()
          optics[1] = { softRoom, probe, grainTile }
          filmTime = 3.17
          watch(0.001, 0.84)
        },
        ...[3.48, 3.91, 4.18, 4.49, 5.1].map((sec) => second(sec, () => watch(beats(sec, closing), beats(sec, middle)))),
      ],
    },
    // Ayakkabının parçaları ilk çizimde hazırlanır (katman gölgeleri, dokular)
    {
      last: 11,
      scenes: [
        ...[5.9, 6.3, 6.5, 6.8, 7.3].map((sec) => second(sec, () => handover(sec, beats(sec, closing), beats(sec, middle)))),
        second(7.3, () => settledShoe(W, H)),
      ],
    },
    {
      last: 17,
      start: () => {
        atelier = makeRoom()
        return atelier.init(frames)
      },
      scenes: [
        () => {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.drawImage(atelier.lace(8.89, w, h, W, H, 0, 0, 440), 0, 0)
        },
        () => {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.drawImage(atelier.room(0, 9.08, w, h, portrait), 0, 0)
        },
      ],
      end: () => atelier.flushPrime(),
    },
    { last: 17, scenes: [11.97, 12.21, 12.48, 12.69].map((sec) => () => signature(sec, ctx.canvas)) },
  ]
  for (const { last, start, scenes, end } of parts) {
    progress(0)
    while (ORDER.some((i) => i <= last && !frames[i])) {
      await new Promise((done) => setTimeout(done, 60))
      if (!alive()) return
    }
    await type
    await idle()
    if (!alive()) return
    await start?.()
    for (const [i, scene] of scenes.entries()) {
      await idle(1)
      if (!alive()) return
      rehearse(ctx, scene)
      progress((i + 1) / scenes.length)
    }
    await end?.()
    await idle()
    if (!alive()) return
    prepared++
    // Film bu duraktan çıkmak üzereyse yeni iş başlatılmaz, çıkış hareketine çarpardı
    while (held && prepared > gate && alive()) await frame()
  }
}
/**
 * Film üç görsel ve kulaklık sahnesiyle hemen başlar. Kalan görseller arkada iner, sahneler ekran dururken hazırlanır (prepare).
 */
async function launch() {
  try {
    if (!c) throw Error('canvas')
    frames = []
    progressTimer()
    layout()
    const type = Promise.all([
      document.fonts.load('600 96px ' + FONT, 'Senin köşın'),
      document.fonts.load('italic 300 96px ' + FONT, 'Senin köşın'),
      document.fonts.load('400 40px ' + FONT, 'Bir hayattan diğerine.'),
    ])
    let all
    await new Promise((ok, no) => {
      all = pictures(ok)
      all.catch((e) => {
        no(e)
        fail()
      })
    })
    if (!alive()) return
    ready = true
    draw(pos)
    cv.hidden = false
    // Ekran okuyucu kaydırıcıyı duyursun; kullanıcı bu arada Kapat düğmesine geçtiyse odağı geri alınmaz
    if (parent.document.activeElement === frameElement) cv.focus({ preventScroll: true, focusVisible: false })
    const tile = document.createElement('canvas')
    tile.width = cv.width
    tile.height = cv.height
    // Sayfada durur: ekranda olmayan yüzeyin çizimini tarayıcı sonraya bırakır, takılma ilk gerçek sahneye kalır
    tile.id = 'rehearsal'
    stage.append(tile)
    const ctx = tile.getContext('2d', { alpha: false })
    if (!ctx) throw Error('canvas')
    // Her biri ayrı karede: aynı karede üst üste çizilenlerin alttakilerini tarayıcı atlar
    for (const sec of [0, 0.2, 0.4, 0.6, 0.84, 1.2]) {
      rehearse(ctx, () => headphones(sec))
      await frame()
    }
    hint.hidden = false
    await idle(3)
    if (!alive()) return
    tell('ready')
    // Site filmi belirtir (intro.css, 200 ms); kulaklık ondan sonra parçalarına ayrılır, yoksa iki görüntü üst üste biner
    await new Promise((done) => setTimeout(done, 220))
    if (!alive()) return
    state = 'active'
    go(0, 2.4)

    void all.then(() => clearTimeout(watchdog))
    await prepare(ctx, type)
    // Kullanılmış görseller film iki saniye durunca bırakılır (duraklar daha kısa): bellek boşaltmak da kare kaçırtır
    await idle(120)
    tile.remove()
    if (alive()) frames.length = 12
  } catch {
    fail()
  }
}
// Adresi elle açan ana sayfaya gider: film yalnız sitenin içinde oynar
if (parent === window) location.replace('/')
else {
  tell('opened')
  wordmark.decode().catch(() => {})
  launch()
}
