import './kit.css';

/** The account UI's shared controls (docs/research/accounts-ux.md §10, docs/systems/ui.md › The account kit). */
export { createAvatar, createBadge, PERSON, type Avatar, type Badge } from './avatar';
export { accountButton, confirmRow, createDialog, type ConfirmOptions, type Dialog, type DialogOptions, type KitHost } from './dialog';
export { checkOnLeave, createField, createForm, type Field, type FieldOptions, type Form, type FormAction, type FormOptions } from './form';
export { createMenu, createTabs, type Menu, type MenuItem, type TabDef, type Tabs } from './menu';
export { createToaster, TOAST_MS, type Toast, type Toaster } from './toast';
