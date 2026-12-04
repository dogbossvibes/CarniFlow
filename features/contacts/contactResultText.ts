import type { TranslationKey } from '@/i18n';
import type { ContactSendResult } from '@/services/contactService';

/** Text zu jeder Antwort von contact_request_send. */
export const CONTACT_RESULT_TEXT: Record<ContactSendResult, TranslationKey> = {
  sent: 'contacts.resultSent', already_connected: 'contacts.resultAlready', incoming_pending: 'contacts.resultIncoming',
  blocked_by_you: 'contacts.resultBlockedByYou', invalid_code: 'contacts.resultInvalidCode', not_found: 'contacts.resultNotFound',
  self: 'contacts.resultSelf', rate_limited: 'contacts.resultRateLimited', failed: 'contacts.actionFailed',
};
