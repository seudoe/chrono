import { useState, type ReactNode } from 'react';
import { Button, Dialog, TextField } from '@kalends/ui-kit';
import { t } from './i18n.js';

export interface NameDialogProps {
  readonly title: string;
  readonly label: string;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (name: string) => void;
  readonly initial?: string | undefined;
}

/** Asks for one short name (saved view, virtual folder). */
export function NameDialog(props: NameDialogProps): ReactNode {
  const [name, setName] = useState(props.initial ?? '');
  const ok = name.trim() !== '';
  const submit = (): void => {
    if (!ok) return;
    props.onSubmit(name.trim());
    setName('');
  };
  return (
    <Dialog
      title={props.title}
      isOpen={props.isOpen}
      onOpenChange={(o) => {
        if (!o) props.onClose();
      }}
      actions={
        <>
          <Button variant="secondary" onPress={props.onClose}>
            {t('editor.cancel')}
          </Button>
          <Button variant="primary" isDisabled={!ok} onPress={submit}>
            {t('name.save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField label={props.label} value={name} onChange={setName} />
      </form>
    </Dialog>
  );
}
