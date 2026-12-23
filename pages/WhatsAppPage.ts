import { expect, type Page, type Locator } from '@playwright/test';
import path from 'node:path';
import type { Turn, BotReply } from '../tests/types';
import { sendWithMessageBudget } from '../utils/messageBudget';

export const WhatsAppSelectors = {
  messageBox: 'footer div[contenteditable="true"]',
  messages: '#main [data-testid^="conv-msg-"]',
  pane: '#main',
} as const;

const nowIso = () => new Date().toISOString();

const cleanMessageText = (value: string): string =>
  value
    .replace(/\s*\n?\d{1,2}:\d{2}(?:\s?[ap]m)?\s*$/i, '')
    .trim();

export class WhatsAppPage {
  constructor(
    private readonly page: Page,
    private readonly minGapSeconds = 5,
    private readonly replyTimeoutMs = 120_000,
    private readonly messageCap = 270,
    private readonly replyQuietMs = 10_000,
    private readonly messageBudgetPath = path.join('runs', 'message-budget.json'),
  ) {
    this.page.setDefaultTimeout(10_000);
  }

  get messageBox(): Locator {
    return this.page.locator(WhatsAppSelectors.messageBox).last();
  }

  async screenshot(): Promise<Buffer> {
    return this.page.screenshot({ fullPage: false });
  }

  private async expandCollapsedReply(message: Locator): Promise<void> {
    const readMore = message.getByText('Read more', { exact: true });
    if (await readMore.count() === 0) {
      return;
    }

    const collapsedText = await message.innerText();
    await readMore.first().click();
    await expect.poll(
      () => message.innerText(),
      { timeout: this.replyTimeoutMs },
    ).not.toBe(collapsedText);
  }

  private sendWithinBudget(send: () => Promise<void>): Promise<void> {
    return sendWithMessageBudget(
      this.messageBudgetPath,
      this.messageCap,
      this.minGapSeconds * 1000,
      milliseconds => this.page.waitForTimeout(milliseconds),
      send,
    ).then(() => undefined);
  }

  private async waitForReply(
    previousIds: string[],
    sent: string,
    sentAt: string,
    replyContainsAll?: string[],
  ): Promise<{
    replies: BotReply[];
    latency: number | null;
    completionMet: boolean | null;
  }> {
    const messages = this.page.locator(WhatsAppSelectors.messages);
    const sentText = sent.trim().toLowerCase();
    const response = await this.page.evaluate(
      ({ selector, paneSelector, previousIds, sentText, phrases, timeoutMs, quietMs }) =>
        new Promise<{
          replyReceivedAt: number | null;
          messageTimes: Record<string, number>;
          completionMet: boolean | null;
        }>((resolve, reject) => {
          const pane = document.querySelector(paneSelector);
          if (!pane) {
            reject(new Error(`Reply pane not found: ${paneSelector}`));
            return;
          }

          let replyReceivedAt: number | null = null;
          const messageTimes = Object.create(null) as Record<string, number>;
          let completionMet: boolean | null = phrases?.length ? false : null;
          let quietTimer: number | undefined;
          let deadlineTimer: number;

          const observer = new MutationObserver(() => {
            const messages = [...document.querySelectorAll(selector)]
              .flatMap(element => {
                const id = element.getAttribute('data-id');
                const text = (element as HTMLElement).innerText
                  .replace(/\s*\n?\d{1,2}:\d{1,2}(?:\s?[ap]m)?\s*$/i, '')
                  .trim()
                  .toLowerCase();
                return id && !previousIds.includes(id) && text && text !== sentText
                  ? [{ id, text }]
                  : [];
              });
            const timestamp = Date.now();
            for (const entry of messages) {
              if (messageTimes[entry.id] === undefined) {
                messageTimes[entry.id] = timestamp;
              }
            }
            if (messages.length && replyReceivedAt === null) {
              replyReceivedAt = timestamp;
            }
            if (phrases?.length) {
              const text = messages.map(message => message.text).join('\n');
              completionMet = phrases.every(phrase => text.includes(phrase.toLowerCase()));
            }
            if (messages.length > 0 && (!phrases?.length || completionMet)) {
              if (quietTimer !== undefined) {
                window.clearTimeout(quietTimer);
              }
              quietTimer = window.setTimeout(() => {
                observer.disconnect();
                window.clearTimeout(deadlineTimer);
                resolve({ replyReceivedAt, messageTimes, completionMet });
              }, quietMs);
            } else if (quietTimer !== undefined) {
              window.clearTimeout(quietTimer);
              quietTimer = undefined;
            }
          });

          observer.observe(pane, {
            childList: true,
            subtree: true,
            characterData: true,
          });

          const existingMessages = [...document.querySelectorAll(selector)]
            .flatMap(element => {
              const id = element.getAttribute('data-id');
              const text = (element as HTMLElement).innerText
                .replace(/\s*\n?\d{1,2}:\d{1,2}(?:\s?[ap]m)?\s*$/i, '')
                .trim()
                .toLowerCase();
              return id && !previousIds.includes(id) && text && text !== sentText
                ? [{ id, text }]
                : [];
            });
          const initialTimestamp = Date.now();
          for (const entry of existingMessages) {
            if (messageTimes[entry.id] === undefined) {
              messageTimes[entry.id] = initialTimestamp;
            }
          }
          if (existingMessages.length && replyReceivedAt === null) {
            replyReceivedAt = initialTimestamp;
          }
          if (phrases?.length) {
            const text = existingMessages.map(message => message.text).join('\n');
            completionMet = phrases.every(phrase => text.includes(phrase.toLowerCase()));
          }
          if (existingMessages.length > 0 && (!phrases?.length || completionMet)) {
            quietTimer = window.setTimeout(() => {
              observer.disconnect();
              window.clearTimeout(deadlineTimer);
              resolve({ replyReceivedAt, messageTimes, completionMet });
            }, quietMs);
          }

          deadlineTimer = window.setTimeout(() => {
            observer.disconnect();
            if (quietTimer !== undefined) {
              window.clearTimeout(quietTimer);
            }
            resolve({ replyReceivedAt, messageTimes, completionMet });
          }, timeoutMs);
        }),
      {
        selector: WhatsAppSelectors.messages,
        paneSelector: WhatsAppSelectors.pane,
        previousIds,
        sentText,
        phrases: replyContainsAll,
        timeoutMs: this.replyTimeoutMs,
        quietMs: this.replyQuietMs,
      },
    );

    const currentMessages = await messages.evaluateAll((elements) =>
      elements
        .map((element, domIndex) => ({
          id: element.getAttribute('data-id'),
          domIndex,
        }))
        .filter((message): message is { id: string; domIndex: number } =>
          message.id !== null,
        ),
    );
    const replies: BotReply[] = [];

    for (const messageEntry of currentMessages) {
      if (previousIds.includes(messageEntry.id)) {
        continue;
      }
      const message = messages.nth(messageEntry.domIndex);
      await this.expandCollapsedReply(message);
      const text = cleanMessageText(await message.innerText());
      if (!text || text.toLowerCase() === sentText) {
        continue;
      }
      replies.push({
        text,
        received_at: response.messageTimes[messageEntry.id] === undefined
          ? nowIso()
          : new Date(response.messageTimes[messageEntry.id]).toISOString(),
      });
    }

    return {
      replies,
      latency: response.replyReceivedAt === null
        ? null
        : (response.replyReceivedAt - Date.parse(sentAt)) / 1000,
      completionMet: response.completionMet,
    };
  }

  private async recordTurn(
    kind: string,
    sent: string,
    sentAt: string,
    previousIds: string[],
    expectsReply: boolean,
    replyContainsAll?: string[],
  ): Promise<Turn> {
    const response = expectsReply
      ? await this.waitForReply(previousIds, sent, sentAt, replyContainsAll)
      : { replies: [], latency: null, completionMet: null };

    return {
      kind,
      sent,
      sent_at: sentAt,
      expects_reply: expectsReply,
      latency_s: response.latency,
      replies: response.replies,
      reply_completion_met: response.completionMet ?? undefined,
    };
  }

  private async getMessageIds(): Promise<string[]> {
    return this.page.locator(WhatsAppSelectors.messages).evaluateAll((elements) =>
      elements
        .map((element) => element.getAttribute('data-id'))
        .filter((id): id is string => id !== null),
    );
  }

  async openChat(
    contactName: string,
    baseUrl = 'https://web.whatsapp.com/',
  ): Promise<void> {
    const normalizedContactName = contactName.trim();
    if (!normalizedContactName) {
      throw new Error('BOT_CONTACT_NAME_INVALID: Configure the bot contact name in cases.yaml.');
    }

    await this.page.goto(baseUrl);
    const searchBox = this.page.getByRole('textbox', {
      name: 'Search or start a new chat',
    });
    await expect(searchBox).toBeVisible();
    await searchBox.fill(normalizedContactName);
     await this.page.keyboard.press('Enter');
    

    const botChat = this.page.getByText(normalizedContactName, { exact: true }).first();
    try {
      await expect(botChat).toBeVisible();
    } catch (error) {
      throw new Error(
        `BOT_CHAT_NOT_FOUND: Searching for ${normalizedContactName} did not show the matching WhatsApp contact.`,
        { cause: error },
      );
    }

    await botChat.click();

    await expect(this.page.getByRole('button', {
      name: `Contact info ${normalizedContactName}`,
    })).toBeVisible();
    await expect(this.messageBox).toBeVisible();
  }

  async sendMessage(
    message: string,
    expectsReply = true,
    replyContainsAll?: string[],
  ): Promise<Turn> {
    const previousIds = await this.getMessageIds();
    await this.messageBox.click();
    await this.messageBox.fill(message);
    await this.sendWithinBudget(() => this.messageBox.press('Enter'));
    const sentAt = nowIso();

    return this.recordTurn(
      `send:${message}`,
      message,
      sentAt,
      previousIds,
      expectsReply,
      replyContainsAll,
    );
  }

  async clickReply(label: string, expectsReply = true): Promise<Turn> {
    const messages = this.page.locator(WhatsAppSelectors.messages);
    const previousIds = await this.getMessageIds();
    const reply = messages.getByText(label, { exact: false }).last();
    await this.sendWithinBudget(() => reply.click());
    const sentAt = nowIso();

    return this.recordTurn(
      `click:${label}`,
      label,
      sentAt,
      previousIds,
      expectsReply,
    );
  }
}
