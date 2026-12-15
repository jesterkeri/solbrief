// The first setup screen reads the wallet through a native provider these tests do not have. This stands in
// for it with the same two things the setup tests use: the app's name and one button to go on.
// The real screen is tested in test/brief-connect.test.tsx.
import { Pressable, Text } from 'react-native'

export function BriefConnect({ onNext }: { onNext: () => void }) {
  return (
    <>
      <Text>Sol Brief</Text>
      <Pressable onPress={onNext}>
        <Text>Continue</Text>
      </Pressable>
    </>
  )
}
