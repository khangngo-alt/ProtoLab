# ProtoLab: the expansion (E1 to E7)

Milestones M1 to M7 are in [design.md](design.md). These come after them, one at a time, each tried before the next starts. BenchTwin is the main inspiration: we take ideas from it, not its artwork, wording or models.

- **E1: More parts and a shopping list**, in two stages.
  - **1A Shopping list (built).** A *Shopping* tab lists what's on the bench with a price range each, a total and a CSV file. `parts/catalog.ts` holds the prices, `lib/shopping.ts` groups and adds them up, and `workbench/ShoppingList.tsx` shows them. A part without a price fails the tests.
  - **1B Six new parts (built).** AA battery pack, NPN transistor, buck converter, ULN2003 driver, stepper motor and IR receiver, with three templates: Transistor fan, Remote-controlled light and Stepper dial. `circuit/transistorChecks.ts` has the transistor's warnings, `runtime/nec.ts` the remote's signal, `ta/chat/extras.ts` the Terminal's phrases, and `workbench/art/kit.tsx` the drawings. The transistor is a switch here, not an amplifier.
- **E2: Schematic view (built).** The same circuit as a proper diagram, edited from either side. `schematic/symbols.ts` has a symbol for every part, `diagram.ts` arranges them and finds the nets, `route.ts` draws the wires, and `edit.ts` turns connecting and disconnecting into jumper wires on the breadboard. Where a symbol was dragged to is saved in the project as `schematic`. Without that, the diagram arranges itself. Both views read the same netlist.
- **E3: 3D bench**, in two stages.
  - **3A Look around and run (built).** A third view, *3D*, of the same project. `bench3d/models.ts` describes every part as simple shapes in tenths of an inch, and has no Three.js in it. `face.ts` paints the part's own 2D drawing onto those shapes, so screens and labels never differ from the breadboard view. `live.ts` and `trouble.ts` work out what turns, glows, smokes and sparks. `View3D.tsx` puts it together, and loads only when it's opened. If turning the view is choppy, shadows switch off (`pace.ts`). A part without a model fails the tests.
  - **3B Build in 3D (built).** Drag parts in, move, turn, delete and wire them, and use knobs, switches and sliders. Every change goes through the same `workbench/edit.ts` as the breadboard view. `bench3d/pick.ts` works out which pin the pointer is on and where a part lands, and `Hands.tsx` finds what is under the pointer. Boards turn the view when dragged, until they've been picked. Wires bend here too (`bends.ts`), and the multimeter and the Lab TA's *Show me where* work as they do on the breadboard.
- **E4: CAD.** Import STL and OBJ files, build simple shapes, and fix parts to them so that motors move them.
- **E5: Claude tutor.** Open question: AI in ProtoLab stays free, so this can't be a chat that someone pays for by use. An MCP server that students connect to their own Claude is one way.
- **E6: Look at it on an iPhone**, at real size. Guest projects live in one browser, so a QR code needs a share link or sign-in behind it.
- **E7: LEGO SPIKE Prime.** A hub, motors and a driving base, programmed in SPIKE's own Python. Some time after E4, because it needs 3D and moving parts.

## Prices

Each part has a range in US dollars, before tax and shipping. The low end is a generic part or a share of a multipack, and the high end is one from a well-known shop. They were looked up in December 2026 at Adafruit, SparkFun, PiShop, Waveshare, ELEGOO, Walmart and eBay, with Raspberry Pi's own price news for the Pi 4. Prices with no solid source for one end are marked `estimated`, and the tab puts a star on them. There are no shop links yet; `purchaseUrl` is ready for them.

When you check the prices again, change `CHECKED` in `parts/catalog.ts` too.
