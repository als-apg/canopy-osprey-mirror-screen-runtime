// The Hare frames the e2e PV socket mock (installHareMock in hostFixture.ts)
// serves: the `initial` frame a subscribe answers and the `diff` frame an
// update sends, built from the spec's MockChannel options.
//
// A CHAR array (`charArray`) is served in two forms. Every client gets
// `data[pv]` as canopy serves a CA DBR_CHAR array: text cut at the first
// NUL, marked `charArray: true` (no other payload has the key). A client whose subscribe carried `charArrays: "numbers"` for the PV also
// gets `numbers[pv]`: the same DTO with the byte list as its value, `valueKind`
// `waveform` and `charArray: true`. `meta[pv]` is the one per-PV meta either way,
// and a frame that has no numbers-form CHAR channel carries no `numbers` key.
//
// The frame shape is canopy's, as its recorded vectors show it
// (e2e/fixtures/hare-char-arrays.json, a byte copy of the SDK's; checked by
// src/hareMockVectors.test.ts): every DTO carries `alarmStatus`, a `diff`
// carries `count` and the server's `timestamp` (seconds), and a CHAR array
// longer than the server's `max_array_elements` is cut in the numbers form
// only, with the server's error there; its text form is the whole array's
// text up to the first NUL, with no error. A CHAR array that is not connected
// has the value null, no mark and no numbers form.

/** A value a channel serves: a scalar, text, or an array of either. */
export type MockValue = number | string | readonly number[] | readonly string[];

/**
 * What one channel of the mocked socket holds, where a spec needs more than
 * the default (the value 1, connected, NO_ALARM, precision 2, no unit, no limits).
 */
export interface MockChannel {
  /**
   * What the value is: a number (`scalar`), a state of an enum channel
   * (`enum`), text (`string`) or an array (`waveform`). Not stated: `string` on
   * a `charArray` channel; for an array value `enum` when the channel states
   * `enumChoices`, else `waveform`; for a scalar value `enum` when the channel
   * states `enumChoices`, else `scalar`.
   */
  valueKind?: 'scalar' | 'enum' | 'string' | 'waveform';
  /**
   * The value; 1 when not stated, or empty text on a `string` channel. An
   * array is served as an array (a number or string array). On a `charArray`
   * channel it is the byte list (0-255).
   */
  value?: MockValue;
  connected?: boolean;
  units?: string;
  precision?: number;
  controlLow?: number;
  controlHigh?: number;
  /** Display limits (HOPR/LOPR); null when not stated. */
  displayLow?: number;
  displayHigh?: number;
  /** An enum channel's state strings (MBBO ZRST..FFST); null when not stated. */
  enumChoices?: readonly string[];
  /**
   * Write access as the server reports it. Not stated: only WRITABLE_PV is
   * writable, or every channel with the mock's `writableByDefault`. An
   * explicit null (access not known) passes through as null.
   */
  writable?: boolean | null;
  /** Alarm limits (LOLO/LOW/HIGH/HIHI); null when not stated. */
  alarmLow?: number;
  warningLow?: number;
  warningHigh?: number;
  alarmHigh?: number;
  /** The value's alarm severity; NO_ALARM when not stated. */
  severity?: 'NO_ALARM' | 'MINOR' | 'MAJOR' | 'INVALID';
  /** The value's CA alarm status (the DTO's `alarmStatus`); 0 when not stated. */
  alarmStatus?: number;
  /**
   * The server's error for the value (the DTO's `error`); null when not
   * stated. Served in `data` and, on a `charArray` channel, in `numbers`
   * alike, except that a numbers form cut at the frame's `maxArrayElements`
   * carries the server's truncation error instead.
   */
  error?: string;
  /**
   * A CA CHAR array: `value` is its byte list. `data` serves it as text cut
   * at the first NUL, marked `charArray: true`; a numbers-form subscriber also gets `numbers[pv]`.
   */
  charArray?: boolean;
}

/** PVs the mock serves as writable when a channel states nothing and the mock is not `writableByDefault`. */
export const WRITABLE_PV = 'PROBE:WRITE';

/** The kind the channel states, else what its value and choices say. */
export function channelValueKind(channel: MockChannel): 'scalar' | 'enum' | 'string' | 'waveform' {
  if (channel.valueKind) return channel.valueKind;
  if (channel.charArray) return 'string';
  if (Array.isArray(channel.value)) return channel.enumChoices ? 'enum' : 'waveform';
  return channel.enumChoices ? 'enum' : 'scalar';
}

/** A CHAR array's bytes as canopy's text form serves them: up to the first NUL. */
export function charArrayText(bytes: readonly number[]): string {
  const nul = bytes.indexOf(0);
  return String.fromCharCode(...(nul < 0 ? bytes : bytes.slice(0, nul)));
}

function bytesOf(channel: MockChannel): number[] {
  const value = channel.value;
  if (!Array.isArray(value)) return [];
  return (value as readonly unknown[]).map((b) => Number(b));
}

/** Whether the server holds a CHAR array for the channel: none while it is not connected. */
const holdsCharArray = (channel: MockChannel): boolean =>
  channel.charArray === true && channel.connected !== false;

function servedValue(channel: MockChannel): MockValue | null {
  if (channel.charArray) return holdsCharArray(channel) ? charArrayText(bytesOf(channel)) : null;
  if (channel.value !== undefined)
    return Array.isArray(channel.value) ? [...channel.value] : channel.value;
  return channelValueKind(channel) === 'string' ? '' : 1;
}

/** The `data[pv]` DTO of a channel. */
export function pvValue(pv: string, channel: MockChannel = {}, tsNs = Date.now() * 1e6) {
  return {
    pv,
    value: servedValue(channel),
    valueKind: channelValueKind(channel),
    severity: channel.severity ?? 'NO_ALARM',
    alarmStatus: channel.alarmStatus ?? 0,
    tsNs,
    connected: channel.connected ?? true,
    error: channel.error ?? null,
    ...(holdsCharArray(channel) ? { charArray: true as const } : {}),
  };
}

/**
 * The `numbers[pv]` DTO of a CHAR array channel: the bytes, no NUL cut. With
 * `maxArrayElements`, an array longer than it is cut to it and carries the
 * server's error (`array truncated to <max> of <n> elements`).
 */
export function pvNumbers(
  pv: string,
  channel: MockChannel,
  tsNs = Date.now() * 1e6,
  maxArrayElements?: number
) {
  const bytes = bytesOf(channel);
  const cut = maxArrayElements !== undefined && bytes.length > maxArrayElements;
  const dto = pvValue(pv, channel, tsNs);
  return {
    ...dto,
    value: cut ? bytes.slice(0, maxArrayElements) : bytes,
    valueKind: 'waveform',
    error: cut ? `array truncated to ${maxArrayElements} of ${bytes.length} elements` : dto.error,
  };
}

/** The `meta[pv]` of a channel, one per PV whatever the client's form. */
export function pvMeta(pv: string, channel: MockChannel = {}, writableByDefault = false) {
  const nil = {
    units: channel.units ?? null,
    precision: channel.precision ?? 2,
    description: null,
    enumChoices: channel.enumChoices ?? null,
  };
  const limits = {
    displayLow: channel.displayLow ?? null,
    displayHigh: channel.displayHigh ?? null,
    controlLow: channel.controlLow ?? null,
    controlHigh: channel.controlHigh ?? null,
  };
  const alarms = {
    warningLow: channel.warningLow ?? null,
    warningHigh: channel.warningHigh ?? null,
    alarmLow: channel.alarmLow ?? null,
    alarmHigh: channel.alarmHigh ?? null,
  };
  return {
    pv,
    valueKind: channelValueKind(channel),
    ...nil,
    ...limits,
    ...alarms,
    // Unstated: null, as Hare serves a channel whose access it cannot tell
    // (canopy contracts/pv.py `writable: bool | None = None`).
    writable:
      'writable' in channel
        ? channel.writable
        : writableByDefault || pv === WRITABLE_PV
          ? true
          : null,
    form: null,
  };
}

/**
 * Whether a channel name still holds a macro (`${X}` or `$(X)`). No server
 * answers such a name (caQtDM monitors it literally, caqtdm_lib.cpp:4667-4671),
 * so the mock serves it never connected unless the spec states `connected`.
 */
export function hasUnexpandedMacro(pv: string): boolean {
  return /\$\{[^}]*\}|\$\([^)]*\)/.test(pv);
}

/** What buildHareFrames builds one frame from. */
export interface HareFrameRequest {
  /** `initial` (a subscribe's answer: data, meta, count) or `diff` (data only). */
  type: 'initial' | 'diff';
  /** The PVs the frame carries, in order. */
  pvs: readonly string[];
  /** The channels by name; a PV not named holds the default. */
  channels?: Readonly<Record<string, MockChannel>>;
  /** As HareMockOptions.writableByDefault; read for `meta` only. */
  writableByDefault?: boolean;
  /** Whether this client holds `pv` in the numbers form (its subscribe carried `charArrays: "numbers"`). */
  numbersForm?: (pv: string) => boolean;
  /** The DTOs' timestamp in ns; now when not stated. */
  tsNs?: number;
  /** A `diff` frame's own timestamp, in seconds; now when not stated. */
  timestamp?: number;
  /**
   * The server's `max_array_elements`: a numbers-form CHAR array longer than
   * it is cut to it. Not stated: no cut.
   */
  maxArrayElements?: number;
}

/**
 * Builds the `initial` or `diff` frame one client receives. `numbers` appears
 * only when the client holds a `charArray` channel among `pvs` in the numbers
 * form, and then holds exactly those channels.
 */
export function buildHareFrames(req: HareFrameRequest): Record<string, unknown> {
  const tsNs = req.tsNs ?? Date.now() * 1e6;
  const channel = (pv: string): MockChannel => {
    const stated = req.channels?.[pv] ?? {};
    return hasUnexpandedMacro(pv) && !('connected' in stated)
      ? { ...stated, connected: false }
      : stated;
  };
  const frame: Record<string, unknown> = {
    type: req.type,
    data: Object.fromEntries(req.pvs.map((pv) => [pv, pvValue(pv, channel(pv), tsNs)])),
  };
  if (req.type === 'initial') {
    frame.meta = Object.fromEntries(
      req.pvs.map((pv) => [pv, pvMeta(pv, channel(pv), req.writableByDefault ?? false)])
    );
  }
  frame.count = req.pvs.length;
  if (req.type === 'diff') frame.timestamp = req.timestamp ?? Date.now() / 1000;
  const numbered = req.pvs.filter((pv) => holdsCharArray(channel(pv)) && req.numbersForm?.(pv));
  if (numbered.length) {
    frame.numbers = Object.fromEntries(
      numbered.map((pv) => [pv, pvNumbers(pv, channel(pv), tsNs, req.maxArrayElements)])
    );
  }
  return frame;
}
