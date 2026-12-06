import { listPages } from '../library/repository.js'
import { assertPageUnlocked } from '../library/service.js'

// An attachment shared with a protected note must not bypass that note's lock.
export function assertAttachmentUnlocked(userId: string, url: string) {
  for (const page of listPages(userId)) {
    if (page.content_json.includes(url)) assertPageUnlocked(page.id, userId)
  }
}
