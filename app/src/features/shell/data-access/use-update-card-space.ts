import { createContext, useContext } from 'react'

// How far from the bottom of the screen the update card reaches while it shows (0 when it does not), so a screen can
// let its last lines scroll clear of it (Codex updates r1, 11). The card floats over the screens and measures itself.
export const UpdateCardSpace = createContext<{ space: number; setSpace: (space: number) => void }>({
  setSpace: () => {},
  space: 0,
})
export const useUpdateCardSpace = () => useContext(UpdateCardSpace)
