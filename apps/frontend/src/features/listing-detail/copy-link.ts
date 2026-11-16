/**
 * Metni panoya kopyalar. `navigator.clipboard` yalnız güvenli bağlantıda (https veya localhost) vardır; yerel
 * sunucu http ile açılırsa eski yöntem (`execCommand('copy')`) denenir. İkisi de olmazsa `false` döner, arayüz
 * bağlantıyı elle kopyalanacak biçimde gösterir.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // güvenli olmayan bağlam veya izin yok: aşağıdaki yedek yönteme geç
  }
  // Gizli metin kutusu odağı alır; kopyalamadan sonra odak düğmeye geri döner (klavye kullanıcısı yerini kaybetmesin)
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  area.remove()
  focused?.focus()
  return ok
}
