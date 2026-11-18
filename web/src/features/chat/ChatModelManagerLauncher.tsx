import { ModelManagerLauncher } from '../ai/ModelManagerLauncher'
import { useCatChat } from './ChatContext'

export function ChatModelManagerLauncher() {
  const chat = useCatChat()
  return <ModelManagerLauncher scope="chat" onChanged={chat.refreshAfterModelChange}
    runtimeController={{ state: chat.runtimeStatus, setState: chat.updateRuntimeStatus }}
    settingsController={{ info: chat.info, refresh: chat.refreshSettings }} />
}
