import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconEye, IconEyeOff } from '@/components/ui/icons';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { apiKeysApi } from '@/services/api/apiKeys';
import { apiClient } from '@/services/api/client';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import type { ClientApiKey } from '@/types/config';
import { maskApiKey } from '@/utils/format';
import { getErrorMessage } from '@/utils/helpers';
import { createClientKeysLoader, type ClientKeysLoader } from './clientKeysLoader';
import styles from './ClientKeysPage.module.scss';

const ICON_SIZE = 16;

interface ClientKeyRowProps {
  entry: ClientApiKey;
  index: number;
  onSave: (key: string, name: string) => Promise<void>;
}

export function ClientKeyRow({ entry, index, onSave }: ClientKeyRowProps) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState(entry.name);
  const [saving, setSaving] = useState(false);
  const nextName = draft.trim();
  const masked = maskApiKey(entry.key);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    await onSave(entry.key, nextName);
    setSaving(false);
  };

  return (
    <li className={styles.row}>
      <span className={styles.index}>#{index + 1}</span>
      <form className={styles.nameForm} onSubmit={handleSubmit}>
        <input
          className={`input ${styles.nameInput}`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('client_keys.unnamed')}
          aria-label={t('client_keys.name_label', { key: masked })}
          disabled={saving}
        />
        <Button type="submit" size="sm" disabled={saving || nextName === entry.name}>
          {t('common.save')}
        </Button>
      </form>
      <span className={styles.keyCell}>
        <code className={styles.keyValue}>{revealed ? entry.key : masked}</code>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setRevealed((value) => !value)}
          aria-pressed={revealed}
          aria-label={t(revealed ? 'client_keys.hide' : 'client_keys.reveal')}
        >
          {revealed ? <IconEyeOff size={ICON_SIZE} /> : <IconEye size={ICON_SIZE} />}
        </Button>
      </span>
    </li>
  );
}

export function ClientKeysPage() {
  const { t } = useTranslation();
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const updateConfigValue = useConfigStore((state) => state.updateConfigValue);
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [keys, setKeys] = useState<ClientApiKey[] | null>(null);
  const [error, setError] = useState('');
  const [loader, setLoader] = useState<ClientKeysLoader | null>(null);

  // One loader per mount: disposing is final, and StrictMode remounts in development,
  // so the remount needs a fresh loader rather than the disposed one.
  useEffect(() => {
    const mounted = createClientKeysLoader({
      list: apiKeysApi.list,
      getConnectionRevision: () => apiClient.getConnectionRevision(),
    });
    setLoader(mounted);
    return () => mounted.dispose();
  }, []);

  const load = useCallback(async () => {
    if (!loader) return;
    if (!connected) {
      setError(t('notification.connection_required'));
      return;
    }
    setError('');
    const result = await loader.load();
    if (result.status === 'obsolete') return;
    if (result.status === 'failed') {
      setError(getErrorMessage(result.error, t('client_keys.load_failed')));
      return;
    }
    setKeys(result.keys);
    updateConfigValue('api-keys', result.keys);
  }, [connected, loader, t, updateConfigValue]);

  useHeaderRefresh(load, connected);

  useEffect(() => {
    void load();
  }, [load]);

  // Never rejects: failures become a notification, so rows need no error handling.
  const save = async (key: string, name: string) => {
    if (!loader) return;
    const result = await loader.mutate(() => apiKeysApi.rename(key, name));
    // A save that outlived its page or connection must not notify or reload into the new one.
    if (result.status === 'obsolete') return;
    if (result.status === 'failed') {
      showNotification(getErrorMessage(result.error, t('client_keys.save_failed')), 'error');
    } else {
      showNotification(t('client_keys.save_success'), 'success');
    }
    // Reload either way so the list reflects what the server holds.
    await load();
  };

  const namedCount = keys?.filter((entry) => entry.name).length ?? 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t('nav.client_keys')}</h1>
        <p className={styles.description}>{t('client_keys.description')}</p>
        {keys && keys.length > 0 && (
          <p className={styles.meta}>
            {t('client_keys.meta', { named: namedCount, total: keys.length })}
          </p>
        )}
      </header>

      {error ? (
        <EmptyState title={t('client_keys.load_failed')} description={error} />
      ) : keys === null ? (
        <div className={styles.status}>{t('common.loading')}</div>
      ) : keys.length === 0 ? (
        <EmptyState
          title={t('client_keys.empty_title')}
          description={t('client_keys.empty_desc')}
        />
      ) : (
        <ol className={styles.list}>
          {keys.map((entry, index) => (
            // Keyed by name too, so a reload with a new server name resets the row draft.
            <ClientKeyRow
              key={`${index}:${entry.key}:${entry.name}`}
              entry={entry}
              index={index}
              onSave={save}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
