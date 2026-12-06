const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const url=process.env.TEST_URL||'http://localhost:3109/operations/';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--no-sandbox']});
 const pages=[];
 const newPage=async()=>{const ctx=await browser.newContext();pages.push(ctx);return ctx.newPage()};
 try{
  const planner=await newPage();
  await planner.goto(url);
  await planner.getByRole('button',{name:'Create workspace'}).click();
  const plannerKey=await planner.locator('pre').innerText();
  await planner.getByRole('link',{name:'Open workspace'}).click();
  async function invite(role) {
    await planner.goto(url);
    await planner.locator('select[name=role]').selectOption(role);
    await planner.getByRole('button',{name:'Create one-time code'}).click();
    const code=await planner.locator('pre').innerText();
    const member=await newPage();
    await member.goto(url);
    await member.getByLabel('One-time access code').fill(code);
    await member.getByRole('button',{name:'Join',exact:true}).click();
    await member.getByRole('link',{name:'Open workspace'}).click();
    return member;
  }
  const transitReviewer=await invite('transit reviewer');
  const vendor=await invite('vendor');
  const permitReviewer=await invite('permit reviewer');

  await planner.goto(url);
  await planner.getByRole('link',{name:'New service plan'}).click();
  await planner.getByLabel('Title').fill('Weekend library access');
  await planner.getByLabel('Planning question').fill('Compare Saturday and Sunday access on the bundled GTFS feed.');
  await planner.getByRole('button',{name:'Save draft'}).click();
  await planner.getByText('McAllen Main Library').waitFor();
  await planner.getByLabel('Action note').fill('Please review the schedule comparison.');
  await planner.getByRole('button',{name:'Submit for review'}).click();
  const planUrl=planner.url();
  await transitReviewer.goto(url);
  await transitReviewer.getByRole('link',{name:'Weekend library access'}).click();
  await transitReviewer.getByLabel('Action note').fill('Approved for the simulated planning exercise.');
  await transitReviewer.getByRole('button',{name:'Approve plan'}).click();
  await transitReviewer.locator('.record-meta strong').getByText('approved',{exact:true}).waitFor();

  await vendor.goto(url);
  await vendor.getByRole('link',{name:'New permit case'}).click();
  await vendor.getByLabel('Title').fill('Sample taco truck');
  await vendor.getByLabel('Operation summary (sample data only)').fill('Fictional mobile vendor preparing tacos on site.');
  await vendor.getByRole('button',{name:'Save draft'}).click();
  await vendor.getByLabel('Action note').fill('First submission for checklist review.');
  await vendor.getByRole('button',{name:'Submit for review'}).click();
  const caseUrl=vendor.url();
  await permitReviewer.goto(url);
  await permitReviewer.getByRole('link',{name:'Sample taco truck'}).click();
  await permitReviewer.getByLabel('Action note').fill('Clarify whether this is a regular McAllen location or an event.');
  await permitReviewer.getByRole('button',{name:'Request changes'}).click();
  await permitReviewer.locator('.record-meta strong').getByText('changes requested').waitFor();
  await vendor.goto(caseUrl);
  await vendor.getByText('Edit draft').click();
  await vendor.getByLabel('Operating site').selectOption('event');
  await vendor.getByRole('button',{name:'Save revision'}).click();
  await vendor.getByLabel('Action note').fill('Updated the operating site to a special event.');
  await vendor.getByRole('button',{name:'Submit for review'}).click();
  await permitReviewer.goto(caseUrl);
  await permitReviewer.getByLabel('Action note').fill('Sample checklist reviewed.');
  await permitReviewer.getByRole('button',{name:'Mark preparation reviewed'}).click();
  await permitReviewer.locator('.record-meta strong').getByText('preparation reviewed').waitFor();

  const unrelated=await newPage();
  await unrelated.goto(url);
  await unrelated.getByRole('button',{name:'Create workspace'}).click();
  await unrelated.getByRole('link',{name:'Open workspace'}).click();
  assert.equal((await unrelated.goto(planUrl)).status(),404);
  assert.equal((await permitReviewer.goto(planUrl)).status(),404);
  await planner.goto(url);
  await planner.getByRole('button',{name:'Sign out'}).click();
  await planner.getByLabel('Sign-in key').fill(plannerKey);
  await planner.getByRole('button',{name:'Sign in',exact:true}).click();
  await planner.getByRole('link',{name:'Weekend library access'}).click();
  await planner.locator('.record-meta strong').getByText('approved',{exact:true}).waitFor();
  console.log('Verified transit approval, permit corrections and resubmission, account return, and role/workspace isolation.');
 }finally{for(const ctx of pages) await ctx.close(); await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
