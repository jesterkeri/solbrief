/// <reference types="jest" />
// The brief's cards are a deck: a sideways drag moves to the next card or the one before, a short drag or a
// vertical one does not, and the button does the same without a swipe.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native'
import { Text } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { Deck } = require('@/features/brief/ui/deck')
const { items } = require('./fixtures/brief-live-jup-work.json')
const three = [items[0], items[1], { ...items[1], event: { ...items[1].event, id: 'third' } }]
const show = (list: typeof items) =>
  render(<Deck items={list} render={(i: (typeof items)[0]) => <Text>{`card ${i.event.id}`}</Text>} />)
const front = () => within(screen.getByTestId('deck-front'))

// A finger going from (200, 200) by (dx, dy) in even steps, as React Native reports it to a responder.
async function drag(dx: number, dy: number, ms = 600) {
  const view = screen.getByTestId('deck-front')
  const event = (k: number, was: number) => {
    const t = { x: 200 + (dx * k) / 10, y: 200 + (dy * k) / 10 }
    const p = { x: 200 + (dx * was) / 10, y: 200 + (dy * was) / 10 }
    const time = 1000 + (ms * k) / 10
    const touch = {
      currentPageX: t.x,
      currentPageY: t.y,
      currentTimeStamp: time,
      previousPageX: p.x,
      previousPageY: p.y,
      previousTimeStamp: 1000 + (ms * was) / 10,
      startPageX: 200,
      startPageY: 200,
      startTimeStamp: 1000,
      touchActive: true,
    }
    return {
      nativeEvent: { touches: [{}] },
      touchHistory: {
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: time,
        numberActiveTouches: 1,
        touchBank: [touch],
      },
    }
  }
  const h = view.props
  let claimed = false
  await act(async () => {
    h.onStartShouldSetResponderCapture(event(0, 0))
    for (let k = 1; k <= 10; k++) {
      if (!claimed && h.onMoveShouldSetResponderCapture(event(k, k - 1))) {
        claimed = true
        h.onResponderGrant(event(k, k - 1))
      } else if (claimed) h.onResponderMove(event(k, k - 1))
    }
    if (claimed) h.onResponderRelease(event(10, 10))
  })
  return claimed
}

test('a swipe left brings the next card, and the last one leads back to the first', async () => {
  await show(three)
  front().getByText(`card ${three[0].event.id}`)
  for (const k of [1, 2, 0]) {
    expect(await drag(-160, 5)).toBe(true)
    await waitFor(() => front().getByText(`card ${three[k].event.id}`))
    screen.getByText(new RegExp(`^${k + 1} of 3\\.`))
  }
})

test('a swipe right goes back', async () => {
  await show(three)
  await drag(160, 5)
  await waitFor(() => front().getByText('card third'))
  await drag(160, 5)
  await waitFor(() => front().getByText(`card ${three[1].event.id}`))
})

test('a short slow drag keeps the card, and a vertical drag is left to the page', async () => {
  await show(three)
  expect(await drag(-50, 0)).toBe(true)
  expect(await drag(-30, -200)).toBe(false)
  await act(async () => new Promise((r) => setTimeout(r, 400)))
  front().getByText(`card ${three[0].event.id}`)
})

test('the button moves to the next card', async () => {
  await show(three)
  await fireEvent.press(screen.getByRole('button', { name: 'Next card' }))
  front().getByText(`card ${three[1].event.id}`)
})

test('one card alone is not a deck', async () => {
  await show([three[0]])
  expect(screen.queryByRole('button', { name: 'Next card' })).toBeNull()
  expect(screen.queryByTestId('deck-front')).toBeNull()
})
