import test from 'node:test';
import assert from 'node:assert/strict';
import {directoryEvents,eventPhase,liveCompetitions,nextBoundary,visibleRankings} from '../src/eventVisibility.js';
import {rankingPhase,resultsReleaseAt} from '../shared/results.js';
import {archiveDirectory} from '../server/archive.js';

const event = {id:'quiz',mode:'open',opens:100,closes:200,count:20,seconds:30};

test('official competitions go live at opening and move to history at entry close',()=>{
  for (const [now,status] of [[99,'upcoming'],[100,'open'],[199,'open'],[200,'closed'],[201,'closed']]) {
    assert.equal(eventPhase(event,now),status);
    assert.equal(liveCompetitions([event],now).length,status==='open'?1:0);
    assert.equal(directoryEvents([event],'current',now).length,status==='closed'?0:1);
    assert.equal(directoryEvents([event],'finished',now).length,status==='closed'?1:0);
    assert.equal(directoryEvents([event],'all',now).length,1);
  }
});

test('only currently running official events appear in live selectors',()=>{
  const paid={...event,id:'invitational',mode:'paid'};
  const practice={...event,id:'practice',mode:'practice'};
  const stopped={...event,id:'stopped',stoppedAt:145};
  const scheduled={...event,id:'scheduled',opens:300,closes:400};
  const archive=archiveDirectory();
  const events=[...archive,event,paid,practice,stopped,scheduled];
  assert.deepEqual(liveCompetitions(events,150),[event,paid]);
  assert.deepEqual(directoryEvents(events,'open',150),[event,paid,practice]);
  assert.deepEqual(directoryEvents(events,'upcoming',150),[scheduled]);
  assert.deepEqual(directoryEvents(events,'history',150),archive);
  assert.deepEqual(directoryEvents(events,'finished',150),[stopped]);
  assert.equal(nextBoundary(events,99),100);
  assert.equal(nextBoundary(events,150),200);
  assert.equal(nextBoundary(events,200),300);
  assert.equal(nextBoundary(events,400),resultsReleaseAt(stopped));
  const day=86400000;
  assert.equal(nextBoundary(events,resultsReleaseAt(scheduled)),145+day);
  assert.deepEqual(directoryEvents(events,'history',day+145),[...archive,stopped]);
  assert.deepEqual(directoryEvents([event],'finished',day+199),[event]);
  assert.deepEqual(directoryEvents([event],'finished',day+200),[]);
  assert.deepEqual(directoryEvents([event],'history',day+200),[event]);
});

test('each closed competition has its own twelve-hour window; open competitions take priority',()=>{
  const later={...event,id:'evening',opens:250,closes:300};
  const events=[event,later];
  const release=resultsReleaseAt(event);
  assert.equal(release,event.closes+12*60*60*1000);
  assert.deepEqual(visibleRankings(events,250),[later,event]);
  assert.deepEqual(visibleRankings(events,release-1),[later,event]);
  assert.deepEqual(visibleRankings(events,release),[later]);
  assert.deepEqual(visibleRankings(events,resultsReleaseAt(later)),[]);
  assert.equal(rankingPhase(event,release-1),'provisional');
  assert.equal(rankingPhase(event,release),'final');
  assert.equal(rankingPhase({...event,mode:'practice'},release),'unavailable');
});
