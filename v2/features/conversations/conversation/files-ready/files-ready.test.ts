import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fileReadiness,
  filesProgress,
  filesProgressLine,
  latestSentDocumentIds,
  pageBeingRead,
  stillReadingQuestion,
  type WatchedFile,
} from './files-ready.ts';

const ready: WatchedFile = { facts: { upload_status: 'completed', extraction_status: 'done', ocr_status: null } };
const reading = (pages_read: number, page_count: number): WatchedFile => ({
  facts: { upload_status: 'completed', extraction_status: 'pending', pages_read, page_count },
});

describe('fileReadiness', () => {
  it('an upload with no answer is uploading', () => {
    assert.equal(fileReadiness({ uploading: true }), 'uploading');
    assert.equal(fileReadiness({ facts: { upload_status: 'pending' } }), 'uploading');
  });

  it('a file not asked about yet is still being read', () => {
    assert.equal(fileReadiness({ facts: null }), 'reading');
  });

  it('read, empty and skipped end the reading; pending does not', () => {
    assert.equal(fileReadiness(ready), 'ready');
    assert.equal(fileReadiness({ facts: { extraction_status: 'empty', ocr_status: null } }), 'ready');
    assert.equal(fileReadiness({ facts: { extraction_status: 'skipped' } }), 'ready');
    assert.equal(fileReadiness(reading(1, 6)), 'reading');
  });

  it('a scan whose pages are still read is reading, a mixed PDF too', () => {
    assert.equal(fileReadiness({ facts: { extraction_status: 'empty', ocr_status: 'pending' } }), 'reading');
    assert.equal(fileReadiness({ facts: { extraction_status: 'done', ocr_status: 'pending' } }), 'reading');
    assert.equal(fileReadiness({ facts: { extraction_status: 'empty', ocr_status: 'partial' } }), 'ready');
  });

  it('a refused upload or reading has failed (Backend fix 2: a refused file ends failed or done)', () => {
    assert.equal(fileReadiness({ facts: { upload_status: 'failed' } }), 'failed');
    assert.equal(fileReadiness({ facts: { upload_status: 'completed', extraction_status: 'failed', ocr_status: null } }), 'failed');
  });

  it('a server with no reading status has nothing to wait for', () => {
    assert.equal(fileReadiness({ facts: { upload_status: 'completed' } }), 'ready');
  });
});

describe('pageBeingRead', () => {
  it('names the next page of the typed text', () => {
    assert.deepEqual(pageBeingRead(reading(1, 6).facts), { page: 2, of: 6 });
    assert.deepEqual(pageBeingRead(reading(6, 6).facts), { page: 6, of: 6 });
  });

  it('names the scanned pages once the text is read', () => {
    assert.deepEqual(
      pageBeingRead({ extraction_status: 'empty', ocr_status: 'pending', scanned_pages: 40, ocr_pages_read: 9 }),
      { page: 10, of: 40 },
    );
  });

  it('is null without counts', () => {
    assert.equal(pageBeingRead({ extraction_status: 'pending' }), null);
    assert.equal(pageBeingRead({ extraction_status: 'pending', pages_read: 0, page_count: 0 }), null);
  });
});

describe('filesProgressLine', () => {
  it('says how many are ready and the page being read', () => {
    const files = [ready, ready, ready, ready, reading(1, 6), { uploading: true }];
    assert.equal(filesProgressLine(files), '4 of 6 files ready · reading page 2 of 6');
  });

  it('says uploading when only uploads are left', () => {
    assert.equal(filesProgressLine([ready, { uploading: true }]), '1 of 2 files ready · uploading');
  });

  it('says reading without counts', () => {
    assert.equal(filesProgressLine([{ facts: { extraction_status: 'pending' } }]), '0 of 1 file ready · reading');
  });

  it('goes when every file is ready or failed', () => {
    assert.equal(filesProgressLine([ready, { facts: { upload_status: 'failed' } }]), null);
    assert.equal(filesProgressLine([]), null);
  });
});

describe('stillReadingQuestion', () => {
  it('asks in the spec words', () => {
    const progress = filesProgress([ready, ready, ready, ready, reading(1, 6), { uploading: true }]);
    assert.equal(stillReadingQuestion(progress), '2 of 6 files are still being read. Go ahead with what is ready, or wait?');
  });

  it('one file still read', () => {
    const progress = filesProgress([ready, reading(0, 3)]);
    assert.equal(stillReadingQuestion(progress), '1 of 2 files is still being read. Go ahead with what is ready, or wait?');
  });
});

describe('latestSentDocumentIds', () => {
  const doc = (file_id: number) => ({ file_id, file_name: `f${file_id}.pdf`, file_size: 1, mime_type: 'application/pdf' });
  const pic = (file_id: number) => ({ file_id, file_name: `p${file_id}.png`, file_size: 1, mime_type: 'image/png' });

  it('takes the documents of the latest user message that has any', () => {
    const messages = [
      { role: 'user', attachments: [doc(1)] },
      { role: 'assistant' },
      { role: 'user', attachments: [doc(2), pic(3), doc(4)] },
      { role: 'assistant' },
      { role: 'user', attachments: [pic(5)] },
      { role: 'user' },
    ];
    assert.deepEqual(latestSentDocumentIds(messages), [2, 4]);
  });

  it('is empty in a chat with no sent documents', () => {
    assert.deepEqual(latestSentDocumentIds([{ role: 'user' }, { role: 'assistant' }]), []);
  });
});

describe('the box asks before files are read (source)', () => {
  const composer = readFileSync(new URL('../ConversationComposer.tsx', import.meta.url), 'utf8');
  const engine = readFileSync(new URL('../../../../runtime/chat-engine/engine.ts', import.meta.url), 'utf8');

  it('Send asks while a file is uploading or read, where the host passes the sent files', () => {
    assert.match(composer, /if \(asksFirst\(\)\) return;/);
    assert.match(composer, /const uploadHolds = isUploading && !watchFiles;/);
  });

  it('Go ahead sends the flag, after the last upload when one is still going', () => {
    assert.match(composer, /void sendDraft\(input, null, \{ proceedWithReadyFiles: true \}\)/);
    assert.match(composer, /setFilesAsk\('uploads'\)/);
  });

  it('the engine sends proceed_with_ready_files only when asked', () => {
    assert.match(engine, /options\.proceedWithReadyFiles && \{ proceed_with_ready_files: true \}/);
  });
});
