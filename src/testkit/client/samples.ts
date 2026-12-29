// The records that the client suite writes. Each one fills every field that can be written.
// What the connection at hand cannot write is taken out later.

import { z } from 'zod';
import type { JsonValue } from '../../contract/http';
import { AccountType, classificationOf } from '../../model/accounts';
import type { AccountClassification } from '../../model/accounts';
import { ItemType } from '../../model/items';
import { toMinorUnits } from '../../model/money';
import type { RecordType } from '../../model/objects';
import type { CurrencyCode } from '../../model/primitives';
import { Address, TaxMode } from '../../model/shared';
import { TrackingKind } from '../../model/tracking';
import type { Fields } from './record';

/** A field of a type of record, and what is known of the record when it matters, such as its roles. */
export interface Where {
  readonly type: RecordType;
  readonly field: string;
  readonly record?: Fields;
}

/** What a sample is made from. */
export interface Kit {
  readonly home: CurrencyCode;
  /** Gives a text that no other record has. */
  label(): string;
  /** Keeps the values that the connection can write in a field. */
  allowed(where: Where, values: readonly string[]): readonly string[];
  /** The newest record of a type that fits. */
  find(
    type: RecordType,
    fits?: (record: Fields) => boolean,
  ): Fields | undefined;
  /** The newest record of a type that this run wrote. */
  made(type: RecordType): Fields | undefined;
}

/** Makes one sample. It makes another one each time, with a label of its own. */
export type Make = (kit: Kit) => object;

/**
 * A number that goes up by one with each label. An update has other values than the record had,
 * so a field that an update ignores is found.
 */
const countOf = (label: string): number =>
  Number(label.slice(label.lastIndexOf('-') + 1));

/** A day of a month, which is another one for the next label. */
const dayOf = (month: string, label: string): string =>
  `${month}-${String(10 + (countOf(label) % 18))}`;

const JANUARY = '2026-01';
const FEBRUARY = '2026-02';

export const nameOf = (label: string): string => `Billfold test ${label}`;

const ROLES = [
  { isCustomer: true, isVendor: false },
  { isCustomer: false, isVendor: true },
  { isCustomer: true, isVendor: true },
] as const;

const PLACE = {
  line2: 'Floor 2',
  line3: 'Room 3',
  city: 'Denver',
  region: 'CO',
  postalCode: '80202',
  country: 'United States',
  countryCode: 'US',
} as const;

// A connection that cannot give a new contact any of these roles writes one with neither.
const NO_ROLE = { isCustomer: false, isVendor: false } as const;

/** The roles that the connection can write, or none when it can write none of them. */
function rolesOf(kit: Kit, roles: (typeof ROLES)[number]) {
  const can = (field: 'isCustomer' | 'isVendor') =>
    kit.allowed({ type: 'contact', field }, [String(roles[field])]).length > 0;
  return can('isCustomer') && can('isVendor') ? roles : NO_ROLE;
}

const contacts: readonly Make[] = ROLES.map(wanted => kit => {
  const roles = rolesOf(kit, wanted);
  const label = kit.label();
  const kinds = kit.allowed(
    { type: 'contact', field: 'addresses.kind', record: roles },
    Address.unwrap().shape.kind.options,
  );
  return {
    name: nameOf(label),
    ...roles,
    companyName: `Company ${label}`,
    firstName: `Robin ${label}`,
    lastName: `Sample ${label}`,
    email: `test-${label}@example.com`,
    phone: `555-01${dayOf('', label).slice(1)}`,
    website: `https://example.com/${label}`,
    taxNumber: `12-34567${dayOf('', label).slice(1)}`,
    currency: kit.home,
    accountNumber: label,
    addresses: kinds.map(kind => ({
      kind,
      ...PLACE,
      line1: `${label} Main Street`,
    })),
  };
});

const DEALS = {
  sales: { account: 'income', role: 'isCustomer' },
  purchases: { account: 'expense', role: 'isVendor' },
} as const;
type Deal = keyof typeof DEALS;

/** Whether a tax rate is for this kind of deal. One that does not say is for both. */
const appliesTo = ({ appliesTo: deals }: Fields, deal: Deal): boolean =>
  Array.isArray(deals) ? deals.includes(deal) : true;

const isTaxed = (rate: Fields): boolean => Number(rate['ratePercent']) > 0;

/**
 * The tax rate for something that is sold or bought. One that charges something comes first,
 * because a sample with a rate of zero writes no tax.
 */
function rateFor(kit: Kit, deal: Deal): Fields | undefined {
  const applies = (one: Fields) => appliesTo(one, deal);
  return (
    kit.find('tax_rate', one => applies(one) && isTaxed(one)) ??
    kit.find('tax_rate', applies)
  );
}

/** What the accounts of a part of the books are taxed for. */
const TAXED: Readonly<Partial<Record<AccountClassification, Deal>>> = {
  revenue: 'sales',
  expense: 'purchases',
};

/** A tax rate that fits an account. Any other than these two parts takes one that is for both. */
function rateForAccount(kit: Kit, type: AccountType): Fields | undefined {
  const deal = TAXED[classificationOf(type)];
  return deal === undefined
    ? kit.find(
        'tax_rate',
        one => appliesTo(one, 'sales') && appliesTo(one, 'purchases'),
      )
    : rateFor(kit, deal);
}

function accountOf(kit: Kit, type: AccountType): object {
  const label = kit.label();
  return {
    code: label,
    name: nameOf(label),
    description: `Description ${label}`,
    type,
    currency: kit.home,
    taxRateId: rateForAccount(kit, type)?.['id'],
  };
}

/**
 * An account under the newest account that this run made, of the same type. Many systems let only
 * some of their own accounts have sub-accounts, and a client cannot tell which, so the parent is
 * always one the suite made.
 */
const subAccount: Make = kit => {
  const parent = kit.made('account');
  const type = AccountType.catch('expense').parse(parent?.['type']);
  return { ...accountOf(kit, type), parentId: parent?.['id'] };
};

const accounts: readonly Make[] = [
  ...AccountType.options.map(
    (type): Make =>
      kit =>
        accountOf(kit, type),
  ),
  subAccount,
];

/** The tax rate and the account for something that is sold or bought. */
function booksFor(kit: Kit, deal: Deal) {
  const { account } = DEALS[deal];
  const rate = rateFor(kit, deal);
  return {
    accountId: kit.find('account', one => one['type'] === account)?.['id'],
    taxRateId: rate?.['id'],
    percent: Number(rate?.['ratePercent'] ?? 0),
  };
}

const items: readonly Make[] = ItemType.options.map(type => kit => {
  const label = kit.label();
  const sideOf = (deal: Deal, price: number) => {
    const unitPrice = String(price + (countOf(label) % 2));
    const { accountId, taxRateId } = booksFor(kit, deal);
    const description = `${deal} of ${label}`;
    return { unitPrice, accountId, taxRateId, description };
  };
  return {
    name: nameOf(label),
    code: label,
    description: `Description ${label}`,
    type,
    sales: sideOf('sales', 10),
    purchase: sideOf('purchases', 6),
  };
});

/** A rate that is reported like one that charges something, for sales and then for purchases. */
const rates: readonly Make[] = (['sales', 'purchases'] as const).map(
  deal => kit => {
    const label = kit.label();
    return {
      name: nameOf(label),
      ratePercent: `${String(1 + (countOf(label) % 9))}.25`,
      reportedLikeId: rateFor(kit, deal)?.['id'],
    };
  },
);

const categories: readonly Make[] = [
  kit => {
    const [kind] = kit.allowed(
      { type: 'tracking_category', field: 'kind' },
      TrackingKind.options,
    );
    return { name: nameOf(kit.label()), kind };
  },
];

/** An option at the top of the newest category, and one under it. */
const options: readonly Make[] = [
  kit => ({
    categoryId: kit.find('tracking_category')?.['id'],
    name: nameOf(kit.label()),
  }),
  kit => {
    const parent = kit.made('tracking_option');
    return {
      categoryId: parent?.['categoryId'],
      name: nameOf(kit.label()),
      parentId: parent?.['id'],
    };
  },
];

/** Every tracking option that is known, as a line names it. */
function trackingOf(kit: Kit): readonly object[] {
  const option = kit.find('tracking_option');
  return option === undefined
    ? []
    : [{ categoryId: option['categoryId'], optionId: option['id'] }];
}

/** Minor units of the home currency. A currency that has no amounts gives nothing. */
function amountOf(kit: Kit, value: number): number {
  const minor = toMinorUnits(String(value), kit.home);
  return minor.ok ? minor.value : 0;
}

function taxOf(amount: number, percent: number, mode: string): number {
  const base = mode === 'inclusive' ? 100 + percent : 100;
  return Math.round((amount * percent) / base);
}

const DOCUMENTS = {
  invoice: { deal: 'sales', pays: undefined, until: 'dueDate' },
  bill: { deal: 'purchases', pays: undefined, until: 'dueDate' },
  credit_note: { deal: 'sales', pays: 'invoice', until: undefined },
  vendor_credit: { deal: 'purchases', pays: 'bill', until: undefined },
  estimate: { deal: 'sales', pays: undefined, until: 'expiryDate' },
  purchase_order: { deal: 'purchases', pays: undefined, until: 'expectedDate' },
} as const;
type DocumentType = keyof typeof DOCUMENTS;

const PAYMENTS = {
  payment: { pays: 'invoice' },
  bill_payment: { pays: 'bill' },
  refund: { pays: 'credit_note' },
  vendor_refund: { pays: 'vendor_credit' },
} as const;

/** The type of document that a payment, a credit or a refund is for. */
export const PAID: Readonly<Partial<Record<RecordType, RecordType>>> = {
  credit_note: DOCUMENTS.credit_note.pays,
  vendor_credit: DOCUMENTS.vendor_credit.pays,
  payment: PAYMENTS.payment.pays,
  bill_payment: PAYMENTS.bill_payment.pays,
  refund: PAYMENTS.refund.pays,
  vendor_refund: PAYMENTS.vendor_refund.pays,
};

/** A document that something can still be paid on. */
const findOpen = (kit: Kit, type: RecordType): Fields | undefined =>
  kit.find(
    type,
    ({ status, balance }) => status === 'open' && Number(balance) > 0,
  );

/** What the lines of a sample are made for. */
interface Lined {
  readonly kit: Kit;
  readonly label: string;
  readonly type: RecordType;
  readonly deal: Deal;
}

const Side = z.object({ accountId: z.string() });

/** Whether the side of an item, its sale or its purchase, names an account. */
const hasAccount = (side: JsonValue | undefined): boolean =>
  Side.safeParse(side).success;

const isCounted = (item: Fields): boolean =>
  item['quantityOnHand'] !== undefined;

/**
 * What each line is for: the first names an account and the second an item. A connection that
 * cannot write a line's account takes an item on every line, and one that cannot write a line's
 * item takes an account on every line. An item that is not counted comes
 * first, because a counted one brings rules of stock that a sample does not know. Of those, one
 * that names its account comes first, because a system may refuse a line that names none.
 */
function targetsOf({ kit, type, deal }: Lined) {
  const side = deal === 'sales' ? 'sales' : 'purchase';
  const isSold = (one: Fields) => one[side] !== undefined;
  const item = [
    (one: Fields) => hasAccount(one[side]) && !isCounted(one),
    (one: Fields) => isSold(one) && !isCounted(one),
    isSold,
  ]
    .map(fits => kit.find('item', fits))
    .find(one => one !== undefined);
  const itemId = item?.['id'];
  const isWritten = (field: string) =>
    kit.allowed({ type, field }, ['1']).length > 0;
  const { accountId } = booksFor(kit, deal);
  const first = isWritten('lines.accountId') ? { accountId } : { itemId };
  const second = isWritten('lines.itemId') ? { itemId } : { ...first, itemId };
  return { first, second };
}

function linesOf(asked: Lined, taxMode: string) {
  const { kit, label, type, deal } = asked;
  const { taxRateId, percent } = booksFor(kit, deal);
  const { first, second } = targetsOf(asked);
  const discount = { type, field: 'lines.discountPercent' };
  const isDiscounted = kit.allowed(discount, ['10']).length > 0;
  const hours = 2 + (countOf(label) % 2);
  const lineOf = (value: number) => {
    const amount = amountOf(kit, value);
    const taxAmount = taxOf(amount, percent, taxMode);
    const tax = taxMode === 'none' ? {} : { taxRateId, taxAmount };
    return { unitPrice: '10', amount, tracking: trackingOf(kit), ...tax };
  };
  return [
    {
      ...lineOf(hours * (isDiscounted ? 9 : 10)),
      description: `Hours of ${label}`,
      ...first,
      quantity: String(hours),
      discountPercent: '10',
    },
    {
      ...lineOf(10),
      description: `Piece of ${label}`,
      ...second,
      quantity: '1',
    },
  ];
}

/** The contact that something is sold to or bought from: any contact where none has the role. */
const contactFor = (kit: Kit, deal: Deal) =>
  (kit.find('contact', one => one[DEALS[deal].role] === true) ??
    kit.find('contact'))?.['id'];

/** The document that a sample is made of. */
interface Asked {
  readonly kit: Kit;
  readonly label: string;
  readonly type: DocumentType;
}

/** The contact of a document. A credit goes to the contact of the document that it pays. */
function contactOf({ kit, label, type }: Asked, post: boolean) {
  const { deal, pays, until } = DOCUMENTS[type];
  if (pays === undefined) {
    return {
      contactId: contactFor(kit, deal),
      [until]: dayOf(FEBRUARY, label),
    };
  }
  const paid = post ? findOpen(kit, pays) : undefined;
  const date = dayOf(JANUARY, label);
  return paid === undefined
    ? { contactId: contactFor(kit, deal), allocations: [] }
    : {
        contactId: paid['contactId'],
        allocations: [{ documentId: paid['id'], amount: 1, date }],
      };
}

/** The first way of tax that the connection can write. */
const firstMode = (kit: Kit, type: RecordType): string =>
  kit.allowed({ type, field: 'taxMode' }, TaxMode.options)[0] ?? '';

const makeDocument =
  (type: DocumentType, post: boolean, mode?: string): Make =>
  kit => {
    const label = kit.label();
    const taxMode = mode ?? firstMode(kit, type);
    const { deal } = DOCUMENTS[type];
    return {
      number: label,
      issueDate: dayOf(JANUARY, label),
      currency: kit.home,
      exchangeRate: '1',
      taxMode,
      reference: `Ref ${label}`,
      memo: `Memo ${label}`,
      ...contactOf({ kit, label, type }, post),
      lines: linesOf({ kit, label, type, deal }, taxMode),
      post,
    };
  };

const documents = (type: DocumentType): readonly Make[] => [
  ...TaxMode.options.map(mode => makeDocument(type, true, mode)),
  makeDocument(type, false),
];

const isBank = (one: Fields): boolean => one['type'] === 'bank';

const makeBanked =
  (deal: Deal, mode?: string): Make =>
  kit => {
    const type = 'bank_transaction';
    const label = kit.label();
    const taxMode = mode ?? firstMode(kit, type);
    return {
      direction: deal === 'sales' ? 'received' : 'spent',
      number: label,
      accountId: kit.find('account', isBank)?.['id'],
      contactId: contactFor(kit, deal),
      date: dayOf(JANUARY, label),
      currency: kit.home,
      exchangeRate: '1',
      taxMode,
      reference: `Ref ${label}`,
      memo: `Memo ${label}`,
      lines: linesOf({ kit, label, type, deal }, taxMode),
    };
  };

const transfers: readonly Make[] = [
  kit => {
    const label = kit.label();
    const fromAccountId = kit.find('account', isBank)?.['id'];
    const isOther = (one: Fields) => isBank(one) && one['id'] !== fromAccountId;
    return {
      fromAccountId,
      toAccountId: kit.find('account', isOther)?.['id'],
      date: dayOf(JANUARY, label),
      amount: amountOf(kit, 12 + (countOf(label) % 2)),
      currency: kit.home,
      exchangeRate: '1',
      reference: `Ref ${label}`,
      memo: `Memo ${label}`,
    };
  },
];

const payments = (type: keyof typeof PAYMENTS): readonly Make[] => [
  kit => {
    const label = kit.label();
    const { pays } = PAYMENTS[type];
    const paid = findOpen(kit, pays);
    return {
      contactId: paid?.['contactId'],
      date: dayOf(JANUARY, label),
      currency: kit.home,
      exchangeRate: '1',
      amount: 1,
      accountId: kit.find('account', isBank)?.['id'],
      reference: label,
      memo: `Memo ${label}`,
      allocations: [
        { documentType: pays, documentId: paid?.['id'], amount: 1 },
      ],
    };
  },
];

/**
 * The tax of an entry: on the debit, with a credit that pays it too. Without a tax to write, both
 * sides name a tax rate, and the amounts are the same.
 */
function entryTaxOf(kit: Kit, amount: number) {
  const { taxRateId, percent } = booksFor(kit, 'purchases');
  const field = { type: 'journal_entry', field: 'lines.taxAmount' } as const;
  const isWritten = kit.allowed(field, ['1']).length > 0;
  const taxAmount = isWritten ? taxOf(amount, percent, 'exclusive') : 0;
  return taxAmount === 0
    ? {
        debit: { taxRateId },
        credit: { taxRateId: booksFor(kit, 'sales').taxRateId },
      }
    : {
        debit: { taxRateId, taxAmount },
        credit: { amount: amount + taxAmount },
      };
}

const entries: readonly Make[] = [true, false].map(post => kit => {
  const label = kit.label();
  const amount = amountOf(kit, 12 + (countOf(label) % 2));
  const lineOf = (side: string, deal: Deal) => ({
    accountId: booksFor(kit, deal).accountId,
    side,
    amount,
    description: `${side} of ${label}`,
    contactId: kit.find('contact')?.['id'],
    tracking: trackingOf(kit),
  });
  const { debit, credit } = entryTaxOf(kit, amount);
  return {
    number: label,
    date: dayOf(JANUARY, label),
    currency: kit.home,
    exchangeRate: '1',
    memo: `Memo ${label}`,
    lines: [
      { ...lineOf('debit', 'purchases'), ...debit },
      { ...lineOf('credit', 'sales'), ...credit },
    ],
    post,
  };
});

/** The samples of each type. The setup records that nothing can create have none. */
export const SAMPLES: Readonly<Record<RecordType, readonly Make[]>> = {
  account: accounts,
  contact: contacts,
  item: items,
  tax_rate: rates,
  tracking_category: categories,
  tracking_option: options,
  invoice: documents('invoice'),
  bill: documents('bill'),
  credit_note: documents('credit_note'),
  vendor_credit: documents('vendor_credit'),
  payment: payments('payment'),
  bill_payment: payments('bill_payment'),
  refund: payments('refund'),
  vendor_refund: payments('vendor_refund'),
  journal_entry: entries,
  estimate: documents('estimate'),
  purchase_order: documents('purchase_order'),
  bank_transaction: [
    ...TaxMode.options.map(mode => makeBanked('purchases', mode)),
    makeBanked('sales'),
  ],
  transfer: transfers,
};
