## Amounts without rounding

To keep totals exact, billfold uses whole numbers of each currency's smallest unit. So 19.99 USD is 1999 cents. The library rejects amounts that need rounding, like 19.99 JPY, since yen have no cents.

```javascript Example of billfold
import { fromMinorUnits, toMinorUnits } from '@billfold/server';

const price = toMinorUnits('19.99', 'USD');
console.log(price);
// { ok: true, value: 1999 }

console.log(fromMinorUnits(1999, 'USD'));
// { ok: true, value: '19.99' }

console.log(toMinorUnits('19.99', 'JPY').ok);
// false
```
