import { describe, expect, it } from 'vitest';
import { hostOnly, nodeKey, outlineAlong, rowAncestry, rowStated } from './hostOnly.js';

describe('hostOnly', () => {
  it('lets a host node through', () => {
    expect(() => hostOnly('statedWrites', '', 'w-012')).not.toThrow();
    expect(() => hostOnly('statedWrites', undefined, 'w-012')).not.toThrow();
  });

  it('fails on a node inside an embedded screen instance, naming the path and the node', () => {
    expect(() => hostOnly('statedWrites', '/0:w-100', 'w-012')).toThrow(
      'statedWrites reads the host document only, and /0:w-100 w-012 is inside an embedded screen'
    );
    expect(() => hostOnly('outlineHolding', '/2:w-102', 'w-013')).toThrow(
      /outlineHolding.*\/2:w-102 w-013/
    );
  });
});

describe('outlineAlong', () => {
  // w-2 inside instance /0:w-10, which the host's w-10 (in the host's g-1) holds.
  const ancestry: [string, string][] = [
    ['/0:w-10', 'w-2'],
    ['/0:w-10', 'root'],
    ['', 'w-10'],
    ['', 'g-1'],
    ['', 'root'],
  ];

  it('keys a node by its instance, as data-instance and data-node-id do', () => {
    expect(nodeKey('', 'w-2')).toBe('w-2');
    expect(nodeKey('/0:w-10', 'w-2')).toBe('/0:w-10 w-2');
  });

  it("does not take the host's own node of the same id for the instance's node", () => {
    expect(outlineAlong(ancestry, new Set([nodeKey('', 'w-2')]))).toBeNull();
  });

  it('finds the instance node itself, or the nearest outlined node holding it across the embed', () => {
    expect(outlineAlong(ancestry, new Set([nodeKey('/0:w-10', 'w-2')]))).toBe('/0:w-10 w-2');
    expect(outlineAlong(ancestry, new Set([nodeKey('', 'g-1'), nodeKey('', 'w-10')]))).toBe('w-10');
    expect(outlineAlong(ancestry, new Set([nodeKey('', 'g-1')]))).toBe('g-1');
    expect(outlineAlong(ancestry, new Set())).toBeNull();
  });
});

describe('rowStated and rowAncestry', () => {
  const ancestry: [string, string][] = [
    ['/0:w-10', 'w-2'],
    ['', 'w-10'],
  ];

  it('give every row, host or instance, what the inventory read from its own node', () => {
    expect(rowStated({ instance: '', node: 'w-2', stated: ['99'] })).toEqual(['99']);
    expect(rowStated({ instance: '/0:w-10', node: 'w-2', stated: ['7', '0'] })).toEqual(['7', '0']);
    expect(rowStated({ instance: '/0:w-10', node: 'w-3', stated: [] })).toEqual([]);
    expect(rowAncestry({ instance: '/0:w-10', node: 'w-2', ancestry })).toBe(ancestry);
  });

  it('fail on a row the inventory gave neither, host rows included', () => {
    expect(() => rowStated({ instance: '', node: 'w-2' })).toThrow(
      'w-2 has no stated values in the inventory'
    );
    expect(() => rowStated({ instance: '/0:w-10', node: 'w-2' })).toThrow(
      '/0:w-10 w-2 has no stated values in the inventory'
    );
    expect(() => rowAncestry({ instance: '', node: 'w-2' })).toThrow(
      'w-2 has no ancestry in the inventory'
    );
  });
});
