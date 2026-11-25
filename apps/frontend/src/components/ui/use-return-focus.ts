import { useState } from 'react'

/**
 * Pencere/çekmece kapanınca odak, onu açan öğeye döner (klavye ve ekran okuyucu kullanan kaldığı yerden sürdürür).
 * Radix bunu yalnız kendi `Trigger`ı varsa yapar; bizim pencerelerimiz durumla (`open`) açılıyor.
 * Açan öğe ilk çizimde alınır: sonrasında pencerenin içindeki alan (`autoFocus`) odağı almış olabilir.
 */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void) {
  const [opener] = useState(findOpener)
  return (event: Event) => {
    onCloseAutoFocus?.(event)
    // Açan öğe bilinmiyorsa ya da artık yoksa (ör. silinen ilanın düğmesi) Radix'in kendi davranışı sürer
    if (event.defaultPrevented || !opener?.isConnected) return
    event.preventDefault()
    opener.focus({ preventScroll: true })
  }
}

function findOpener(): HTMLElement | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return null
  // Açılır menüden ("⋯") açıldıysa menü öğesi kapanınca yok olur: menünün düğmesine dönülür
  const menu = active.closest('[role="menu"]')
  return menu ? document.getElementById(menu.getAttribute('aria-labelledby') ?? '') : active
}
