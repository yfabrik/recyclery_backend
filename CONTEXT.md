# Recyclerie

Stores, the people who use the app, weekly planning (who is scheduled to work, who is away, and which tasks run at which store), and sales figures.

## Language

### People

**User** and **Employee** are different kinds of person. Never use one word for the other.

**User**:
A person who interacts with the app (admin, manager, or otherwise). A User may have a role named employee; that person is still a User, not an Employee.
_Avoid_: employee (for a login), staff, account, login

**Employee**:
A person in planning: they belong to Stores, have Workdays and Vacations, and can be assigned to Tasks. Not a User. Do not call a User an Employee because their role is named employee.
_Avoid_: user, staff, login, salarié

**Store manager** (responsable de magasin):
The User who manages a Store. A Store has at most one; a User may manage several. Managing a Store is separate from the role a User has, and it does not make them an Employee of it.
_Avoid_: manager on its own (manager is also a role), assigned Store

### Planning

**Store**:
A physical recyclerie location (magasin). An Employee can belong to several.
_Avoid_: Recyclery (the code model name)

**Workday**:
An Employee's recurring morning or afternoon slot on a weekday, in alternating week1/week2.
_Avoid_: shift, schedule

**Vacation**:
An inclusive calendar-date range during which an Employee is unavailable at every Store. A Vacation has a reason (paid, sick, or other).
_Avoid_: leave, absence (as the record type)

**Presence**:
Who is scheduled to work a given weekday slot, from Workdays. Not actual attendance. A Vacation overlapping that day is a status on that Presence, not a separate list.
_Avoid_: attendance

**Task**:
Work scheduled on a date at a Store, with a start and end time, optionally assigned to Employees.

**Assignment**:
An Employee being on a Task. An Assignment has one or more Time ranges and always at least one; removing the last Time range removes the Assignment.
_Avoid_: affectation

**Time range** (plage horaire):
A stretch of a Task that an Employee covers under an Assignment: a start and an end within the Task's own times. An Employee may have several on the same Task. Time ranges of one Employee never overlap each other, across all Tasks that day, and stay within that Employee's Workday hours as they are when the Time range is written. Changing an Employee's Workdays or adding a Vacation later leaves existing Time ranges untouched; the next change to one of them is checked against the current hours.
_Avoid_: slot, créneau, segment (Workday already owns "slot"; a coverage stretch on the headcount timeline is a different thing)

**Vacation conflict**:
An Employee holding Time ranges on a day covered by a Vacation. It arises when a Vacation is added after the Assignment, since adding a Vacation leaves existing Time ranges untouched. The server refuses any new Assignment or new Time range for an Employee on a Vacation day (409); existing Time ranges stay and can still be changed or deleted, so a Vacation conflict can be cleared. On a Vacation day every Task the Employee does not hold is unavailable to them, and the ones they hold stay assigned.
_Avoid_: clash, overlap (overlap already means two Time ranges sharing minutes). The French UI says "conflit".

### Categories

**Category** (catégorie):
A kind of goods (Vaisselle, Vêtements…) under which items, arrivals, waste and promotions are filed. A Category may have Subcategories.

**Subcategory** (sous-catégorie):
A Category under another one. An item, an arrival or a waste entry in a Category that has Subcategories must name one of them; a Category promotion may leave it out to cover the whole Category.

### Arrivals and labels

**Arrival** (arrivage):
Goods received in one go, recorded by total weight, Category and source, without counting the items in it. An Arrival belongs to the User who recorded it.
_Avoid_: delivery, donation, reception

**Labeled item** (article étiqueté):
One sellable item with a barcode, a price, a weight and a Category. It may come from a known Arrival; most older Labeled items have no known Arrival. Its Category may differ from its Arrival's.
_Avoid_: item or article on its own (transaction items exist too), product

**Label** (étiquette):
The printed tag of a Labeled item, not the record itself. "Labelling an Arrival" means creating its Labeled items and printing their Labels.

**Labelled arrival**:
An Arrival with at least one Labeled item linked to it. It is labelled as a whole: its Labeled items share its weight evenly, and it cannot be labelled a second time. Deleting all its Labeled items makes it unlabelled again. A Labelled arrival cannot be deleted and its weight cannot change.
_Avoid_: processed arrival

### Cash

**Cash register** (caisse):
A physical till belonging to one Store.
_Avoid_: caisse on its own (it also means the cash inside the till)

**Cash session** (session de caisse):
A User's period of selling at one Cash register. It opens with an opening amount (fonds de caisse) and closes with a counted amount. Closing compares the counted amount to the expected amount: the opening amount plus the cash received in the session's Sales. A User has at most one open Cash session. It belongs to a User, never to an Employee.
_Avoid_: shift, caisse on its own

### Sales

**Sale** (vente):
A completed sales transaction of type `sell`. Pending and cancelled transactions are not Sales and count nowhere.
_Avoid_: transaction (it covers both Sales and Refunds)

**Refund** (remboursement):
A completed sales transaction of type `refund`, linked to the Sale it refunds. It is stored with a positive amount and is subtracted in every figure. It counts on its own date, never on the date of the Sale, so past periods never change.
_Avoid_: return, avoir (an avoir is a Store credit)

**Payment** (paiement):
One part of how a Sale is paid: one Payment method and an amount. A Sale has one or more Payments; with more than one it is a mixed payment. "Payment split" means the same thing.
_Avoid_: split (on its own)

**Payment method** (mode de paiement):
How a Payment is made: cash (espèces), card (carte bancaire), cheque (chèque), transfer (virement) or Store credit (avoir).
_Avoid_: mode (on its own), type

**Change** (rendu):
Cash handed back to the customer when the Payments of a Sale add up to more than its total.

**Gross revenue** (CA brut):
The sum of Sales over a period.

**Net revenue** (CA net):
Gross revenue minus Refunds over the same period. Unqualified "revenue" means Net revenue. The number of Sales and the average basket count Sales only.
_Avoid_: turnover, total

**Opening day**:
A calendar day (Paris time) with at least one Sale in the Stores being looked at. Not opening hours, and not a Workday.

**Store credit** (avoir):
A gift card issued instead of paying out a Refund. It is not revenue when issued. Revenue is counted when it pays for a later Sale.

**Category promotion**:
A percentage off every item of a Category, at given Stores and dates.

**Whole-transaction discount** (promotion globale):
A percentage or a fixed amount taken off a whole Sale at the till. In figures by Category, it is shared across the Sale's lines pro rata to their value.
_Avoid_: global promotion (in English)

**Notable discount**:
A Whole-transaction discount that the stores track on its own: 40 % and 5 €. It is matched on type and value.
