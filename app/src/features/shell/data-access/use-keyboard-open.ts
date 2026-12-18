import { useEffect, useState } from 'react'
import { Keyboard } from 'react-native'

// Whether the keyboard is open. The tab bar and the update card step aside while it is, so they do not ride up over
// the field being typed in.
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => setOpen(true)),
      Keyboard.addListener('keyboardDidHide', () => setOpen(false)),
    ]
    return () => subs.forEach((s) => s.remove())
  }, [])
  return open
}
