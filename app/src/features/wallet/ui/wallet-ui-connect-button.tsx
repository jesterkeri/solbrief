import { useToast } from 'heroui-native/toast'

import { MainButton } from '@/features/brief/ui/brief-ui'
import { oneWalletRequest, useWalletRequest } from '@/features/wallet/data-access/wallet-request'
import { formatError } from '@/features/wallet/util/format-error'

const WALLET_CONNECT_TOAST_ID = 'wallet-connect-error'

function getErrorCode(error: unknown) {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    return String(error.code)
  }

  return ''
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message
  }

  if (error !== null && typeof error === 'object' && 'message' in error) {
    return String(error.message)
  }

  return typeof error === 'string' ? error : ''
}

function isWalletConnectionCanceled(error: unknown) {
  const code = getErrorCode(error)
  const message = getErrorMessage(error)

  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'Session not established: Local association cancelled by user' ||
    message.includes('CancellationException') ||
    message.includes('Local association cancelled by user')
  )
}

export function WalletUiConnectButton({
  children = 'Connect wallet',
  connect,
  hint,
}: {
  children?: string
  connect: () => Promise<unknown>
  hint?: string
}) {
  const { toast } = useToast()
  const busy = !!useWalletRequest()

  const handleConnect = () => oneWalletRequest({ kind: 'connect' }, askWallet)

  async function askWallet() {
    try {
      toast.hide(WALLET_CONNECT_TOAST_ID)
      await connect()
    } catch (error) {
      const isCanceled = isWalletConnectionCanceled(error)

      toast.show({
        actionLabel: 'Try again',
        description: isCanceled
          ? 'The wallet connection request was dismissed before authorization completed.'
          : formatError(error),
        duration: 'persistent',
        id: WALLET_CONNECT_TOAST_ID,
        label: isCanceled ? 'Wallet connection canceled' : 'Could not connect wallet',
        onActionPress: ({ hide }) => {
          hide(WALLET_CONNECT_TOAST_ID)
          void handleConnect()
        },
        // Not at the bottom: it stays until it is closed, and would cover the floating tab bar.
        placement: 'top',
        variant: isCanceled ? 'warning' : 'danger',
      })
    }
  }

  return (
    <MainButton
      busy={busy}
      hint={hint}
      icon="wallet"
      label={busy ? 'Opening your wallet' : children}
      onPress={() => void handleConnect()}
    />
  )
}
