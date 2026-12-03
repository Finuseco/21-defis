const BASIC = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà');
const EXTENDED = new Set('\f^{}\\[~]|€');

function unSegment(message) {
  let units = 0;
  for (const char of message) {
    if (BASIC.has(char)) units++;
    else if (EXTENDED.has(char)) units += 2;
    else return message.length <= 70;
  }
  return units <= 160;
}

function retryable(message, seconds = 60) {
  return Object.assign(new Error(message), { retryable: true, seconds });
}

function createSms({ base, key, sender, fetch: fetcher = globalThis.fetch }) {
  return {
    payload(to, message) {
      return { to: `+${to}`, message, ...(sender ? { senderId: sender } : {}) };
    },
    async send(payload, idempotencyKey) {
      let response;
      try {
        response = await fetcher(`${base}/api/v1/b2b/sms/send`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
          headers: {
            Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey
          },
          body: JSON.stringify(payload)
        });
      } catch {
        throw retryable('Réponse de la passerelle SMS indisponible.');
      }
      if (response.status === 429) {
        const value = response.headers.get('Retry-After');
        const pause = /^\d+$/.test(value || '') ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
        throw retryable('Limite de la passerelle SMS atteinte.', Math.max(60, Math.ceil(pause || 60)));
      }
      if ([401, 402, 403, 408, 409, 425].includes(response.status) || response.status >= 500)
        throw retryable(`Passerelle SMS en attente de résolution (HTTP ${response.status}).`);
      if (!response.ok) throw new Error(`SMS refusé par CashPay (HTTP ${response.status}).`);
      const { operation } = await response.json().catch(() => ({}));
      if (response.status !== 202 || operation?.status === 'uncertain' || !operation?.messageId)
        throw retryable('Résultat SMS incertain, rapprochement requis.');
      if (!['queued','accepted','sent','delivered'].includes(operation.status))
        throw retryable('Statut SMS à rapprocher.');
      return String(operation.messageId);
    }
  };
}

module.exports = { createSms, unSegment };
