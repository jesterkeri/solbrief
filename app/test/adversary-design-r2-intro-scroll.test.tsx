/// <reference types="jest" />
// Adversary design r2. The first screen of setup (brief-connect.tsx) is a fixed column: header, artwork
// (flex: 1, minHeight 200, clipped), a 26 px tagline that wraps to three or four lines, then the two buttons.
// It is not inside a ScrollView. With the phone's font or display size turned up (spec 5: nothing cut off when
// the font size is large, on a 360 wide phone) the tagline and header grow, the artwork can shrink only to its
// 200 px minimum, and the rest is pushed past the bottom edge. The buttons are the last children, so
// "Continue without a wallet" (and "Connect wallet") fall off the screen with no way to scroll to them.
// Spec 2: no person can get stuck: every screen always has a way on.
//
// The check is structural because Jest has no layout engine: something on the screen must scroll (a
// ScrollView above the buttons), or the buttons would be unreachable once the content outgrows the screen.
// Every other screen of the app (setup steps, brief, event, settings, wallet) scrolls.
import { render } from '@testing-library/react-native'

jest.mock('@wallet-ui/react-native-kit', () => ({
  useMobileWallet: () => ({ account: undefined, connect: jest.fn() }),
}))
// The first screen names the network since Codex design r1 F9.
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({ cluster: { id: 'solana:devnet', label: 'Devnet' } }),
}))
jest.mock('heroui-native/toast', () => ({ useToast: () => ({ toast: { hide: jest.fn(), show: jest.fn() } }) }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { BriefConnect } = require('@/features/brief/brief-connect')

type Node = { type: string; children?: (Node | string)[] | null }
function find(node: Node | string | null | undefined, test: (n: Node) => boolean, path: Node[] = []): Node[] | null {
  if (!node || typeof node === 'string') return null
  const here = [...path, node]
  if (test(node)) return here
  for (const child of node.children ?? []) {
    const hit = find(child, test, here)
    if (hit) return hit
  }
  return null
}

test('the buttons of the first setup screen sit inside something that scrolls, so a large font cannot strand them', async () => {
  const s = await render(<BriefConnect onNext={() => {}} />)
  const tree = s.toJSON() as unknown as Node
  const hit = find(tree, (n) => n.type === 'Text' && JSON.stringify(n).includes('Continue without a wallet'))!
  expect(hit.some((n) => n.type === 'RCTScrollView')).toBe(true)
})
