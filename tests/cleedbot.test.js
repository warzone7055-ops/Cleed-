import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { crc32, buildZip } from '../lib/zipBuilder.js';
import { encodeAnimatedEmojiGif } from '../lib/gifEncoder.js';
import { ANIMATED_EMOJIS, SPECIAL_ROLES, BOT_META } from '../lib/botData.js';
import { generateBotFiles } from '../lib/botGenerator.js';

test('crc32 matches standard test vector', () => {
  assert.equal(crc32(Buffer.from('123456789', 'ascii')), 0xcbf43926);
});

function decodeFirstGifFrame(buf) {
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const gctFlag = (buf[10] & 0x80) !== 0;
  const gctSize = gctFlag ? 3 * (1 << ((buf[10] & 0x07) + 1)) : 0;
  let pos = 13 + gctSize;
  while (pos < buf.length && buf[pos] !== 0x2c) {
    if (buf[pos] === 0x21) {
      pos += 2;
      while (buf[pos] !== 0) pos += 1 + buf[pos];
      pos += 1;
    } else {
      throw new Error(`Unexpected GIF block 0x${buf[pos].toString(16)}`);
    }
  }
  const fw = buf.readUInt16LE(pos + 5);
  const fh = buf.readUInt16LE(pos + 7);
  pos += 10;
  const minCodeSize = buf[pos++];
  const compressed = [];
  while (buf[pos] !== 0) {
    const len = buf[pos++];
    for (let i = 0; i < len; i++) compressed.push(buf[pos++]);
  }
  let bitBuf = 0;
  let bitCount = 0;
  let cPos = 0;
  let codeSize = minCodeSize + 1;
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const readCode = () => {
    while (bitCount < codeSize) {
      if (cPos >= compressed.length) throw new Error('Unexpected EOF in LZW stream');
      bitBuf |= compressed[cPos++] << bitCount;
      bitCount += 8;
    }
    const code = bitBuf & ((1 << codeSize) - 1);
    bitBuf >>= codeSize;
    bitCount -= codeSize;
    return code;
  };
  let table = [];
  const reset = () => {
    table = [];
    for (let i = 0; i < clearCode; i++) table[i] = [i];
    table[clearCode] = [];
    table[eoiCode] = [];
    codeSize = minCodeSize + 1;
  };
  reset();
  const out = [];
  let prev = null;
  while (true) {
    const code = readCode();
    if (code === clearCode) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoiCode) break;
    let entry;
    if (code < table.length) {
      entry = table[code];
    } else if (code === table.length && prev !== null) {
      entry = [...prev, prev[0]];
    } else {
      throw new Error(`Invalid LZW code ${code} (table=${table.length})`);
    }
    for (const px of entry) out.push(px);
    if (prev !== null && table.length < 4096) {
      table.push([...prev, entry[0]]);
      if (table.length === 1 << codeSize && codeSize < 12) codeSize++;
    }
    prev = entry;
  }
  return { width, height, fw, fh, pixels: out };
}

test('gifEncoder produces valid HD 128x128 animated GIF89a for all 25 monochrome emojis', () => {
  assert.equal(ANIMATED_EMOJIS.length, 25);
  for (const emoji of ANIMATED_EMOJIS) {
    const gif = encodeAnimatedEmojiGif(emoji.name, { size: 128, frames: 8, delayCs: 10 });
    assert.equal(gif.subarray(0, 6).toString('ascii'), 'GIF89a');
    assert.equal(gif.readUInt16LE(6), 128, `${emoji.name} width should be 128`);
    assert.equal(gif.readUInt16LE(8), 128, `${emoji.name} height should be 128`);
    assert.equal(gif.at(-1), 0x3b, `${emoji.name} missing GIF trailer`);
    assert.ok(gif.includes(Buffer.from('NETSCAPE2.0', 'ascii')), `${emoji.name} missing loop extension`);
    assert.ok(gif.length > 1000 && gif.length < 256 * 1024, `${emoji.name} unexpected size ${gif.length}`);
    const decoded = decodeFirstGifFrame(gif);
    assert.equal(decoded.fw, 128);
    assert.equal(decoded.fh, 128);
    assert.equal(decoded.pixels.length, 128 * 128, `${emoji.name} decoded wrong pixel count`);
    assert.equal(decoded.pixels[0], 0, `${emoji.name} top-left corner should be transparent`);
    const opaque = decoded.pixels.filter((p) => p !== 0).length;
    assert.ok(opaque > 500, `${emoji.name} has too few visible pixels (${opaque})`);
  }
});

test('botGenerator includes exact roles, prefix, VR status, 5s rotation, and 25 GIFs', () => {
  const files = generateBotFiles();
  const byPath = new Map(files.map((f) => [f.path, f]));

  assert.ok(byPath.has('CleedBot/bot.py'));
  assert.ok(byPath.has('CleedBot/config.py'));
  assert.ok(byPath.has('CleedBot/database.py'));
  assert.ok(byPath.has('CleedBot/cogs/help_cog.py'));
  assert.ok(byPath.has('CleedBot/cogs/antinuke.py'));
  assert.ok(byPath.has('CleedBot/cogs/quarantine.py'));
  assert.ok(byPath.has('CleedBot/cogs/pfb.py'));
  assert.ok(!byPath.has('CleedBot/cogs/pfs.py'), 'cogs/pfs.py should be removed');
  assert.ok(byPath.has('CleedBot/cogs/rulemaker.py'), 'cogs/rulemaker.py must exist');
  assert.ok(byPath.has('CleedBot/cogs/honeypot.py'));
  assert.ok(byPath.has('CleedBot/cogs/warn_jail.py'));
  assert.ok(byPath.has('CleedBot/cogs/raid.py'));
  assert.ok(byPath.has('CleedBot/cogs/emojis_setup.py'));

  const gifFiles = files.filter((f) => f.path.startsWith('CleedBot/emojis/') && f.path.endsWith('.gif'));
  assert.equal(gifFiles.length, 25);

  const botPy = byPath.get('CleedBot/bot.py').content;
  assert.ok(botPy.includes('Discord VR'));
  assert.ok(botPy.includes('STATUS_INTERVAL_SECONDS'));
  assert.ok(botPy.includes('cogs.rulemaker'));
  assert.ok(!botPy.includes('cogs.pfs'));

  const configPy = byPath.get('CleedBot/config.py').content;
  assert.ok(configPy.includes(`BOT_PREFIX = "${BOT_META.prefix}"`));
  assert.ok(configPy.includes('Create  By  SuperX\\C'));
  for (const role of SPECIAL_ROLES) {
    assert.ok(configPy.includes(role.name), `Missing role ${role.name}`);
  }
  for (let i = 1; i <= 12; i += 1) {
    const code = String(i).padStart(3, '0');
    assert.ok(configPy.includes(`"code": "${code}"`) || configPy.includes(`'code': '${code}'`), `Missing rulemaker code ${code}`);
  }

  const dbPy = byPath.get('CleedBot/database.py').content;
  assert.ok(dbPy.includes('def check_and_log_perm_use('), 'Missing check_and_log_perm_use in database.py');
  assert.ok(dbPy.includes('rulemaker_limits'), 'Missing rulemaker_limits table');

  const rmPy = byPath.get('CleedBot/cogs/rulemaker.py').content;
  assert.ok(rmPy.includes('import json'), 'Missing import json in rulemaker.py');
  assert.ok(rmPy.includes('in1hr'), 'Missing in1hr parameter in rulemaker.py');
  assert.ok(rmPy.includes('in24hr'), 'Missing in24hr parameter in rulemaker.py');
  assert.ok(rmPy.includes('Rule Maker for Whitelist user'), 'Missing Rule Maker panel title');
  assert.ok(rmPy.includes('ApprovalView'), 'Missing Kick/Ban ApprovalView');
  assert.ok(rmPy.includes('discord.ui.ChannelSelect'), 'Missing native ChannelSelect picker');
  assert.ok(rmPy.includes('max_values=25'), 'Missing multi-select channel cap');
  assert.ok(rmPy.includes('name="myperms"'), 'Missing /myperms and %myperms command');
  assert.ok(dbPy.includes('def get_user_perm_grants('), 'Missing get_user_perm_grants in database.py');
  assert.ok(configPy.includes('1586741785655509168'), 'Missing test server ID in config.py');
  assert.ok(!configPy.includes('0x6F4E37'), 'Old brown EMBED_COLOR should be removed');
  assert.ok(configPy.includes('EMBED_COLOR = 0xD4D4D8'), 'Expected pure monochrome EMBED_COLOR = 0xD4D4D8');
  assert.ok(!/brown[- ]theme/i.test(configPy), 'config.py should not mention brown theme');
  assert.ok(botPy.includes('copy_global_to'), 'Missing instant test server slash sync');
  assert.ok(botPy.includes('name="sync"'), 'Missing owner-only %sync command');
  assert.ok(byPath.get('CleedBot/.env.example').content.includes('TEST_GUILD_ID=1586741785655509168'), 'Missing TEST_GUILD_ID in .env.example');

  // Turn 4: warn-to-kick default rules & execution
  assert.ok(dbPy.includes('(3, "kick"), (5, "ban")'), 'Missing default warn escalation rules');
  assert.ok(dbPy.includes('def remove_second_owner('), 'Missing remove_second_owner');
  assert.ok(dbPy.includes('def remove_pfb_trusted('), 'Missing remove_pfb_trusted');
  assert.ok(dbPy.includes('def remove_honeypot_wl('), 'Missing remove_honeypot_wl');
  assert.ok(dbPy.includes('def remove_raid_blacklist('), 'Missing remove_raid_blacklist');

  const warnPy = byPath.get('CleedBot/cogs/warn_jail.py').content;
  assert.ok(warnPy.includes('def _execute_warn_punishment('), 'Missing _execute_warn_punishment');
  assert.ok(warnPy.includes('await member.kick('), 'Warn must actually call member.kick');
  assert.ok(warnPy.includes('name="warn"'), 'Missing /warn slash command');
  assert.ok(warnPy.includes('name="warn_manager_remove"'), 'Missing /warn_manager_remove');
  assert.ok(warnPy.includes('name="jail_manager_remove"'), 'Missing /jail_manager_remove');
  assert.ok(warnPy.includes('name="warn_reset"'), 'Missing /warn_reset');

  // Turn 4: manager remove & whitelist remove across cogs
  const anPy = byPath.get('CleedBot/cogs/antinuke.py').content;
  assert.ok(anPy.includes('name="second_owner_remove"'), 'Missing /antinuke second_owner_remove');
  assert.ok(anPy.includes('whitelist_group'), 'Missing /whitelist command group');
  assert.ok(anPy.includes('name="remove"'), 'Missing /whitelist remove');

  const qPy = byPath.get('CleedBot/cogs/quarantine.py').content;
  assert.ok(qPy.includes('name="managers_remove"'), 'Missing /quarantine managers_remove');
  assert.ok(qPy.includes('name="managers_clear"'), 'Missing /quarantine managers_clear');

  const pfbPy = byPath.get('CleedBot/cogs/pfb.py').content;
  assert.ok(pfbPy.includes('name="untrust"'), 'Missing /pfb untrust');

  const hpPy = byPath.get('CleedBot/cogs/honeypot.py').content;
  assert.ok(hpPy.includes('name="wlhoneypot_remove"'), 'Missing /wlhoneypot_remove');

  const raidPy = byPath.get('CleedBot/cogs/raid.py').content;
  assert.ok(raidPy.includes('name="raidmanager_remove"'), 'Missing /raidmanager_remove');
  assert.ok(raidPy.includes('name="unblacklist"'), 'Missing /unblacklist');

  // Turn 5: Protect Role + all non-Antinuke modules (NO SuperX license lock, original Antinuke preserved)
  assert.ok(byPath.has('CleedBot/cogs/protect_role.py'), 'Missing cogs/protect_role.py');
  assert.ok(byPath.has('CleedBot/cogs/automod.py'), 'Missing cogs/automod.py');
  assert.ok(byPath.has('CleedBot/cogs/night_lock.py'), 'Missing cogs/night_lock.py');
  assert.ok(byPath.has('CleedBot/cogs/logging_backup.py'), 'Missing cogs/logging_backup.py');
  assert.ok(byPath.has('CleedBot/cogs/greetings_tickets.py'), 'Missing cogs/greetings_tickets.py');
  assert.ok(byPath.has('CleedBot/cogs/community.py'), 'Missing cogs/community.py');

  assert.ok(botPy.includes('cogs.protect_role'), 'bot.py missing cogs.protect_role');
  assert.ok(botPy.includes('cogs.automod'), 'bot.py missing cogs.automod');
  assert.ok(botPy.includes('cogs.night_lock'), 'bot.py missing cogs.night_lock');
  assert.ok(botPy.includes('cogs.logging_backup'), 'bot.py missing cogs.logging_backup');
  assert.ok(botPy.includes('cogs.greetings_tickets'), 'bot.py missing cogs.greetings_tickets');
  assert.ok(botPy.includes('cogs.community'), 'bot.py missing cogs.community');

  const prPy = byPath.get('CleedBot/cogs/protect_role.py').content;
  assert.ok(prPy.includes('after.permissions.value & ~before.permissions.value'), 'Protect Role must check added permission bits');
  assert.ok(prPy.includes('await after.edit('), 'Protect Role must revert permissions');
  assert.ok(prPy.includes('await member.kick('), 'Protect Role must kick actor');

  // Ensure SuperX license lock was NOT ported
  assert.ok(!botPy.includes('redeem'), 'License lock should not be in bot.py');
  assert.ok(!anPy.includes('createkey'), 'Antinuke should remain untouched');

  const amPy = byPath.get('CleedBot/cogs/automod.py').content;
  assert.ok(amPy.includes('name="automod"') && amPy.includes('badword'), 'Missing automod commands');

  const nlPy = byPath.get('CleedBot/cogs/night_lock.py').content;
  assert.ok(nlPy.includes('name="night"') && nlPy.includes('name="lockdown"') && nlPy.includes('name="panic"'), 'Missing night/lockdown/panic');

  const lbPy = byPath.get('CleedBot/cogs/logging_backup.py').content;
  assert.ok(lbPy.includes('name="logging"') && lbPy.includes('name="backup"') && lbPy.includes('name="masterpanel"') && lbPy.includes('name="verification"'), 'Missing logging/backup/masterpanel/verification');

  const gtPy = byPath.get('CleedBot/cogs/greetings_tickets.py').content;
  assert.ok(gtPy.includes('name="setwelcome"') && gtPy.includes('name="addticket"') && gtPy.includes('name="addjtc"'), 'Missing welcome/ticket/jtc');

  const cmPy = byPath.get('CleedBot/cogs/community.py').content;
  assert.ok(cmPy.includes('name="creategiveway"') && cmPy.includes('name="addstickey"') && cmPy.includes('name="addselfrole"') && cmPy.includes('name="counter"') && cmPy.includes('name="invites"') && cmPy.includes('name="freeanimated"'), 'Missing community commands');
  assert.ok(cmPy.includes('name="hackwin"'), 'Missing /hackwin slash command');
  assert.ok(cmPy.includes('on_message_free_animated') && cmPy.includes('NO_PING'), 'Missing free animated NO_PING webhook replacer');
  assert.ok(cmPy.includes('on_invite_create') && cmPy.includes('on_member_join_invite_track'), 'Missing live invite tracking listeners');
  assert.ok(dbPy.includes('animated_emoji_map'), 'Missing animated_emoji_map table');

  // Turn 6/7: Music, Bleed Utils, Strict Jail, Config/MasterView/SetupView, 17 cogs, 128x128 GIFs
  const cogFiles = files.filter((f) => f.path.startsWith('CleedBot/cogs/') && f.path.endsWith('.py') && !f.path.endsWith('__init__.py'));
  assert.equal(cogFiles.length, 17, `Expected 17 cogs, got ${cogFiles.length}`);
  assert.ok(byPath.has('CleedBot/cogs/music.py'), 'Missing cogs/music.py');
  assert.ok(byPath.has('CleedBot/cogs/bleed_utils.py'), 'Missing cogs/bleed_utils.py');
  assert.ok(botPy.includes('cogs.music') && botPy.includes('cogs.bleed_utils'), 'bot.py must load music and bleed_utils');
  assert.ok(warnPy.includes('_ensure_jail_role_strict') && warnPy.includes('send_messages_in_threads=False') && warnPy.includes('jail_roles:'), 'Strict jail must position below Quarantine, deny threads/messages, and save/restore roles');
  assert.ok(lbPy.includes('config_group') && lbPy.includes('MasterView') && lbPy.includes('SetupView'), 'Missing /config group, MasterView, or SetupView');
  assert.ok(rmPy.includes('antibypass') && rmPy.includes('rulebreak'), 'Missing antibypass/rulebreak commands');
  assert.ok(raidPy.includes('antiraid_group'), 'Missing /antiraid group');

  for (const gif of gifFiles) {
    assert.equal(gif.content.readUInt16LE(6), 128, `${gif.path} must be 128px wide`);
    assert.equal(gif.content.readUInt16LE(8), 128, `${gif.path} must be 128px high`);
    assert.ok(gif.content.length < 256 * 1024, `${gif.path} exceeds 256KB Discord limit (${gif.content.length})`);
  }

  const reqs = byPath.get('CleedBot/requirements.txt').content;
  assert.ok(reqs.includes('aiohttp') && reqs.includes('yt-dlp') && reqs.includes('PyNaCl'), 'requirements.txt missing aiohttp/yt-dlp/PyNaCl');
});

test('buildZip creates valid archive with all Python files passing python3 py_compile', () => {
  const files = generateBotFiles();
  const zipBuf = buildZip(files);
  assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleedbot-test-'));
  try {
    const zipPath = path.join(tmpDir, 'CleedBot.zip');
    fs.writeFileSync(zipPath, zipBuf);

    // Verify archive integrity with unzip -t
    execFileSync('unzip', ['-tq', zipPath], { stdio: 'pipe' });

    // Extract & compile every Python file using Python 3.11
    execFileSync('unzip', ['-oq', zipPath, '-d', tmpDir], { stdio: 'pipe' });
    const pyFiles = files
      .filter((f) => f.path.endsWith('.py'))
      .map((f) => path.join(tmpDir, f.path));
    execFileSync('python3', ['-m', 'py_compile', ...pyFiles], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
