// Who receives data from a web page, and what kind of service they are.
// Written by hand for QuietTags. Patterns are "host" or "host/path-prefix";
// a host also matches its subdomains, and the most specific pattern wins.

/**
 * rule "stop":   normally a sale or share, so it should go quiet after an opt-out.
 * rule "review": fine if the vendor is your service provider and does not reuse the data for ads.
 * rule "fine":   needed to run the page, or does not identify visitors.
 */
export const KINDS = {
  ads: { label: 'Advertising', rule: 'stop' },
  identity: { label: 'Visitor identification', rule: 'stop' },
  analytics: { label: 'Analytics', rule: 'review' },
  replay: { label: 'Session recording', rule: 'review' },
  marketing: { label: 'Email and SMS marketing', rule: 'review' },
  attribution: { label: 'Ad attribution', rule: 'review' },
  cdp: { label: 'Customer data platform', rule: 'review' },
  testing: { label: 'Testing and personalization', rule: 'review' },
  chat: { label: 'Chat', rule: 'review' },
  embed: { label: 'Video and social embed', rule: 'review' },
  widget: { label: 'Reviews and widgets', rule: 'review' },
  tagmanager: { label: 'Tag manager', rule: 'fine' },
  consent: { label: 'Consent tool', rule: 'fine' },
  platform: { label: 'Site platform', rule: 'fine' },
  payments: { label: 'Payments', rule: 'fine' },
  security: { label: 'Security', rule: 'fine' },
  monitoring: { label: 'Error and speed monitoring', rule: 'fine' },
  private: { label: 'Cookieless analytics', rule: 'fine' },
  cdn: { label: 'Files and fonts', rule: 'fine' },
};

const list = [];
const add = (id, name, kind, spec) => list.push({ id, name, kind, send: [], load: [], cookies: [], ...spec });

/* ---------- Advertising: large platforms ---------- */
add('meta', 'Meta Pixel', 'ads', {
  send: ['facebook.com/tr', 'facebook.com/privacy_sandbox'], load: ['connect.facebook.net'],
  cookies: ['_fbp', '_fbc', 'fr'], account: /[?&]id=(\d{6,20})/, event: /[?&]ev=([^&]+)/,
});
add('google-ads', 'Google Ads', 'ads', {
  send: ['googleads.g.doubleclick.net', 'googleadservices.com/pagead', 'google.com/pagead', 'google.com/ads/', 'google.com/ccm', 'google.com/rmkt', 'ad.doubleclick.net/ccm',
    'td.doubleclick.net', 'stats.g.doubleclick.net', 'googlesyndication.com/ccm', 'pagead2.googlesyndication.com/ccm', 'pagead2.googlesyndication.com/pagead/viewthroughconversion', 'pagead2.googlesyndication.com/pagead/conversion', 'cm.g.doubleclick.net'],
  load: ['googleadservices.com', 'google.com/pagead/conversion_async.js', 'googleads.g.doubleclick.net/pagead/viewthroughconversion.js'],
  cookies: ['_gcl_au', '_gcl_aw', '_gcl_dc', '_gcl_gb', '_gac_*', 'IDE', 'DSID'],
  account: /(?:viewthroughconversion|conversion|1p-user-list|1p-conversion|rmkt\/collect)\/(\d{6,14})|[?&]tid=(AW-\d+)/, event: /[?&]en=([^&]+)/,
});
add('floodlight', 'Google Floodlight', 'ads', {
  send: ['fls.doubleclick.net', 'ade.googlesyndication.com/ddm', 'ad.doubleclick.net/ddm', 'ad.doubleclick.net/activity', 'adservice.google.com'], cookies: [], account: /[;?&/]src=(\d+)|[?&]tid=(DC-\d+)/,
});
add('google-ad-manager', 'Google Ad Manager and AdSense', 'ads', {
  send: ['securepubads.g.doubleclick.net/gampad', 'securepubads.g.doubleclick.net/pagead', 'pagead2.googlesyndication.com/pagead', 'pagead2.googlesyndication.com/pcs', 'googleads.g.doubleclick.net/pagead/ads', 'googleads.g.doubleclick.net/pagead/html'],
  load: ['securepubads.g.doubleclick.net', 'pagead2.googlesyndication.com', 'googlesyndication.com', 'googletagservices.com', 'adtrafficquality.google', '2mdn.net'],
  cookies: ['__gads', '__gpi', '__eoi'], account: /[?&](?:client=ca-)?(pub-\d+)|[?&]iu=(\/\d+)/,
});
add('microsoft-ads', 'Microsoft Advertising (UET)', 'ads', {
  send: ['bat.bing.com/action', 'bat.bing.com/actionp', 'bat.bing.net/action', 'bat.bing.net/actionp', 'c.bing.com'], load: ['bat.bing.com', 'bat.bing.net'],
  cookies: ['_uetsid', '_uetvid', '_uetmsclkid', 'MUID'], account: /[?&]ti=(\d+)/, event: /[?&]evt=([^&]+)/,
});
add('tiktok', 'TikTok Pixel', 'ads', {
  send: ['analytics.tiktok.com/api', 'analytics-sg.tiktok.com/api', 'analytics-ipv6.tiktokw.us'], load: ['analytics.tiktok.com', 'analytics-sg.tiktok.com', 'tiktokw.us'],
  cookies: ['_ttp', '_tt_enable_cookie', 'ttcsid*'], account: /[?&]sdkid=([A-Z0-9]{12,30})/, event: /"event":"([^"]+)"/,
});
add('pinterest', 'Pinterest Tag', 'ads', {
  send: ['ct.pinterest.com'], load: ['s.pinimg.com/ct', 'a6.pinterest.com'], cookies: ['_pin_unauth', '_pinterest_ct_ua', '_derived_epik', '_epik'],
  account: /[?&]tid=(\d+)/, event: /[?&]event=([^&]+)/,
});
add('snap', 'Snap Pixel', 'ads', {
  send: ['tr.snapchat.com', 'tr6.snapchat.com', 'tr-shadow.snapchat.com'], load: ['sc-static.net', 'intg.snapchat.com'], cookies: ['_scid', '_scid_r', '_sctr', '_ScCbts', 'sc_at'],
  account: /[?&]pid=([0-9a-f-]{36})/, event: /[?&]ev=([^&]+)/,
});
add('linkedin', 'LinkedIn Insight Tag', 'ads', {
  send: ['px.ads.linkedin.com', 'px4.ads.linkedin.com', 'dc.ads.linkedin.com', 'linkedin.com/px'], load: ['snap.licdn.com'],
  cookies: ['li_fat_id', 'li_sugr', 'bcookie', 'UserMatchHistory', 'AnalyticsSyncHistory', 'lidc'], account: /[?&]pid=(\d+)/,
});
add('x-ads', 'X (Twitter) Pixel', 'ads', {
  send: ['t.co/i/adsct', 't.co/1/i/adsct', 'analytics.twitter.com', 'ads-twitter.com/adsct'], load: ['ads-twitter.com'],
  cookies: ['_twpid', 'muc_ads', 'personalization_id', 'guest_id_ads', 'guest_id_marketing'], account: /[?&]txn_id=([a-z0-9]+)/,
});
add('reddit', 'Reddit Pixel', 'ads', {
  send: ['alb.reddit.com', 'pixel-config.reddit.com'], load: ['redditstatic.com/ads'], cookies: ['_rdt_uuid', '_rdt_cid', '_rdt_em'],
  account: /[?&]id=((?:t2|a2)_[a-z0-9]+)/, event: /[?&]event=([^&]+)/,
});
add('quora', 'Quora Pixel', 'ads', { send: ['q.quora.com'], load: ['a.quora.com'] });
add('nextdoor', 'Nextdoor Pixel', 'ads', { send: ['flask.nextdoor.com'], load: ['ads.nextdoor.com'] });
add('spotify-ads', 'Spotify Ads', 'ads', { send: ['pixels.spotify.com', 'pixel.byspotify.com/v'], load: ['pixel.byspotify.com'] });
add('amazon-ads', 'Amazon Ads', 'ads', {
  send: ['s.amazon-adsystem.com', 'aax.amazon-adsystem.com', 'aax-us-east.amazon-adsystem.com', 'aax-us-iad.amazon-adsystem.com', 'ara.paa-reporting-advertising.amazon'],
  load: ['c.amazon-adsystem.com', 'amazon-adsystem.com'], cookies: ['ad-id', 'ad-privacy'],
});
add('yahoo-ads', 'Yahoo Ads', 'ads', {
  send: ['sp.analytics.yahoo.com', 'ups.analytics.yahoo.com', 'cms.analytics.yahoo.com', 'pixel.advertising.com', 'ads.yahoo.com'], load: ['s.yimg.com/wi'], cookies: ['A3', 'IDSYNC'],
});
// s.axon.ai holds the address of b.quantarelay.net as a second way in. c.albss.com and res4.applovin.com serve the older loader.
add('applovin', 'AppLovin Axon Pixel', 'ads', { send: ['b.applovin.com', 'b.quantarelay.net'], load: ['s.axon.ai', 'res4.applovin.com', 'c.albss.com', 'b.applovin.com/v1/pixel/config'], cookies: ['_axwrt', '_axwrt_ts', '_aleid', 'axcrt'] });

/* ---------- Advertising: retargeting, native, demand side ---------- */
add('criteo', 'Criteo', 'ads', {
  send: ['sslwidget.criteo.com', 'widget.criteo.com', 'widget.us.criteo.com', 'widget.eu.criteo.com', 'gum.criteo.com', 'mug.criteo.com', 'measurement-api.criteo.com', 'bidder.criteo.com', 'dis.criteo.com'],
  load: ['criteo.com', 'criteo.net'], cookies: ['cto_bundle', 'cto_bidid', 'cto_tld_test'],
});
add('adroll', 'AdRoll', 'ads', { send: ['d.adroll.com', 'x.adroll.com'], load: ['s.adroll.com', 'adroll.com'], cookies: ['__adroll', '__adroll_fpc', '__ar_v4'] });
add('taboola', 'Taboola', 'ads', { send: ['trc.taboola.com', 'trc-events.taboola.com', 'psb.taboola.com', 'pips.taboola.com', 'sync.taboola.com'], load: ['cdn.taboola.com', 'taboola.com'], cookies: ['t_gid', 't_pt_gid', '_tb_sess_r', '_tb_t_ppg'] });
add('outbrain', 'Outbrain', 'ads', { send: ['tr.outbrain.com', 'log.outbrainimg.com', 'sync.outbrain.com', 'mcdp.outbrain.com', 'wave.outbrain.com'], load: ['amplify.outbrain.com', 'widgets.outbrain.com', 'outbrain.com'], cookies: ['obuid', 'outbrain_cid_fetch'] });
add('tradedesk', 'The Trade Desk', 'ads', { send: ['insight.adsrvr.org', 'match.adsrvr.org', 'direct.adsrvr.org'], load: ['js.adsrvr.org', 'adsrvr.org'], cookies: ['TDID', 'TDCPM'], account: /[?&]adv=([a-z0-9]+)/ });
add('stackadapt', 'StackAdapt', 'ads', { send: ['srv.stackadapt.com', 'tags.srv.stackadapt.com/saq_pxl'], load: ['tags.srv.stackadapt.com'], cookies: ['sa-user-id*'] });
add('mntn', 'MNTN (SteelHouse)', 'ads', { send: ['px.mountain.com', 'dx.mountain.com', 'gs.mountain.com', 'px.steelhousemedia.com'], load: ['mountain.com', 'steelhousemedia.com'] });
add('simplifi', 'Simpli.fi', 'ads', { send: ['i.simpli.fi', 'um.simpli.fi'], load: ['tag.simpli.fi', 'simpli.fi'] });
add('rokt', 'Rokt', 'ads', { send: ['wsdk.rokt.com/v1', 'apps.rokt.com/v1', 'apps.rokt-api.com'], load: ['rokt.com', 'rokt-api.com'], cookies: ['RoktRecogniser'] });
add('vibe', 'Vibe', 'ads', { send: ['t.vibe.co'], load: ['s.vibe.co', 'vibe.co'] });
add('tvscientific', 'tvScientific', 'ads', { send: ['tvspix.com/t.png'], load: ['tvspix.com'] });
add('innovid', 'Innovid (TVSquared)', 'ads', { send: ['tvsquared.com/tv2track.php'], load: ['tvsquared.com', 'innovid.com'] });
add('podscribe', 'Podscribe', 'ads', { send: ['verifi.podscribe.com'], load: ['podscribe.com', 'd34r8q7sht0t9k.cloudfront.net'] });
add('wunderkind', 'Wunderkind (BounceX)', 'ads', { send: ['events.bouncex.net', 'api.bounceexchange.com', 'ids.cdnwidget.com'], load: ['tag.bounceexchange.com', 'tag.wknd.ai', 'assets.bounceexchange.com', 'bounceexchange.com', 'cdnwidget.com'], cookies: ['bounceClientVisit*'] });
add('sharethis', 'ShareThis', 'ads', { send: ['l.sharethis.com', 'data.stbuttons.click', 't.sharethis.com'], load: ['sharethis.com'], cookies: ['__stid', '__sharethis_cookie_test__'] });
add('hubspot-ads', 'HubSpot Ads Pixel', 'ads', { load: ['js.hsadspixel.net'] });
add('yandex', 'Yandex Metrica', 'ads', { send: ['mc.yandex.ru/watch', 'mc.yandex.com/watch', 'mc.yandex.ru/sync_cookie_image_check'], load: ['mc.yandex.ru', 'mc.yandex.com', 'yastatic.net/s3/metrika'], cookies: ['_ym_uid', '_ym_d', 'yandexuid'] });

/* ---------- Advertising: exchanges, identity sync, measurement ---------- */
for (const [id, name, hosts, cookies] of [
  ['xandr', 'Xandr (Microsoft)', ['ib.adnxs.com', 'secure.adnxs.com', 'adnxs.com', 'adnxs-simple.com'], ['uuid2', 'anj', 'XANDR_PANID']],
  ['pubmatic', 'PubMatic', ['pubmatic.com'], ['KADUSERCOOKIE', 'PugT']],
  ['magnite', 'Magnite (Rubicon)', ['rubiconproject.com'], ['khaos', 'audit']],
  ['index-exchange', 'Index Exchange', ['casalemedia.com', 'indexww.com'], ['CMID', 'CMPS']],
  ['openx', 'OpenX', ['openx.net', 'openx.com'], ['i']],
  ['triplelift', 'TripleLift', ['3lift.com'], ['tluid']],
  ['sharethrough', 'Sharethrough', ['sharethrough.com'], []],
  ['sovrn', 'Sovrn', ['lijit.com', 'sovrn.com'], ['ljt_reader']],
  ['teads', 'Teads', ['teads.tv'], ['tt_viewer']],
  ['gumgum', 'GumGum', ['gumgum.com'], []],
  ['33across', '33Across', ['33across.com'], []],
  ['medianet', 'Media.net', ['media.net'], []],
  ['equativ', 'Equativ (Smart AdServer)', ['smartadserver.com'], []],
  ['kargo', 'Kargo', ['kargo.com'], []],
  ['sonobi', 'Sonobi', ['sonobi.com'], []],
  ['yieldmo', 'Yieldmo', ['yieldmo.com'], []],
  ['pulsepoint', 'PulsePoint', ['contextweb.com'], []],
  ['onetag', 'OneTag', ['onetag-sys.com'], []],
  ['unruly', 'Nexxen (Unruly)', ['1rx.io', 'unrulymedia.com'], []],
  ['tremor', 'Nexxen (Tremor)', ['tremorhub.com'], []],
  ['smaato', 'Smaato', ['smaato.net'], []],
  ['bidswitch', 'BidSwitch', ['bidswitch.net'], []],
  ['beeswax', 'Beeswax', ['bidr.io'], []],
  ['adform', 'Adform', ['adform.net'], []],
  ['mediamath', 'MediaMath', ['mathtag.com'], ['uuid']],
  ['amobee', 'Amobee', ['turn.com'], []],
  ['epsilon', 'Epsilon (Conversant)', ['dotomi.com'], ['DotomiUser']],
  ['basis', 'Basis (SiteScout)', ['sitescout.com', 'basis.net'], []],
  ['zemanta', 'Zemanta', ['zemanta.com'], []],
  ['zeta', 'Zeta Global', ['rezync.com', 'rfihub.com'], []],
  ['adkernel', 'AdKernel', ['adkernel.com'], []],
  ['adobe-ads', 'Adobe Advertising Cloud', ['everesttech.net'], ['everest_g_v2']],
  ['adobe-audience', 'Adobe Audience Manager', ['demdex.net'], ['demdex']],
  ['salesforce-dmp', 'Salesforce Audience Studio', ['krxd.net'], []],
  ['permutive', 'Permutive', ['permutive.com', 'permutive.app'], ['permutive-id']],
  ['lotame', 'Lotame', ['crwdcntrl.net'], ['_cc_id']],
  ['quantcast', 'Quantcast', ['quantserve.com', 'quantcount.com'], ['__qca', 'mc']],
  ['comscore', 'Comscore', ['scorecardresearch.com'], ['UID', '_scor_uid']],
  ['nielsen', 'Nielsen', ['imrworldwide.com', 'exelator.com'], []],
  ['doubleverify', 'DoubleVerify', ['doubleverify.com'], []],
  ['ias', 'Integral Ad Science', ['adsafeprotected.com'], []],
  ['moat', 'Moat', ['moatads.com'], []],
  ['flashtalking', 'Flashtalking', ['flashtalking.com'], []],
  ['sizmek', 'Sizmek', ['serving-sys.com'], []],
  ['media6degrees', 'Dstillery', ['media6degrees.com'], []],
  ['adgear', 'Samsung Ads', ['adgrx.com', 'samsungads.com'], []],
  ['kevel', 'Kevel', ['adzerk.net'], []],
]) add(id, name, 'ads', { send: hosts, cookies });

/* ---------- Affiliate networks ---------- */
add('impact', 'impact.com', 'ads', { send: ['impactradius-event.com', 'ojrq.net', 'sjv.io'], load: ['utt.impactcdn.com', 'impactcdn.com'], cookies: ['IR_gbd', 'IR_PI', 'IR_*'] });
add('awin', 'Awin', 'ads', { send: ['zenaps.com', 'awin1.com'], load: ['dwin1.com'], cookies: ['_aw_*', 'AwinChannelCookie'] });
add('cj', 'CJ Affiliate', 'ads', { send: ['emjcd.com'], load: ['mczbf.com'], cookies: ['cje', 'cjConsent', 'cjUser'] });
add('rakuten', 'Rakuten Advertising', 'ads', { send: ['track.linksynergy.com', 'ut.rd.linksynergy.com', 'consent.linksynergy.com'], load: ['tag.rmp.rakuten.com', 'linksynergy.com'], cookies: ['rmStore'] });
add('shareasale', 'ShareASale', 'ads', { send: ['shareasale.com', 'shareasale-analytics.com'] });
add('partnerize', 'Partnerize', 'ads', { send: ['prf.hn', 'pepperjamnetwork.com', 'pjtra.com'] });

/* ---------- Visitor identification ---------- */
add('liveramp', 'LiveRamp', 'identity', { send: ['rlcdn.com', 'pippio.com', 'liadm.com/idex'], load: ['ats.rlcdn.com', 'launchpad-wrapper.privacymanager.io'], cookies: ['rlas3', '_lr_env', 'idl_env', '_lr_retry_request', '_lr_geo_location'] });
add('liveintent', 'LiveIntent', 'identity', { send: ['rp.liadm.com', 'i.liadm.com', 'idx.liadm.com', 'i6.liadm.com'], load: ['b-code.liadm.com', 'liadm.com'], cookies: ['_li_dcdm_c', '_lc2_fpi', 'lidid'] });
add('id5', 'ID5', 'identity', { send: ['id5-sync.com'], cookies: ['id5id'] });
add('neustar', 'TransUnion (Neustar)', 'identity', { send: ['agkn.com'] });
add('tapad', 'Tapad', 'identity', { send: ['tapad.com'], cookies: ['TapAd_DID', 'TapAd_TS'] });
add('fullcontact', 'FullContact', 'identity', { send: ['fullcontact.com'] });
add('sixsense', '6sense', 'identity', { send: ['b.6sc.co', 'c.6sc.co', 'ipv6.6sc.co', 'epsilon.6sense.com', 'eps.6sc.co'], load: ['j.6sc.co', '6sc.co', '6sense.com'], cookies: ['_an_uid', '6suuid', '_gd_visitor', '_gd_session'] });
add('demandbase', 'Demandbase', 'identity', { send: ['company-target.com'], load: ['demandbase.com'], cookies: ['tuuid', 'tuuid_lu'] });
add('zoominfo', 'ZoomInfo', 'identity', { send: ['ws.zoominfo.com'], load: ['zoominfo.com', 'zi-scripts.com'], cookies: ['_zitok', 'visitorId'] });
add('bombora', 'Bombora', 'identity', { send: ['ml314.com'] });
add('clearbit', 'Clearbit', 'identity', { send: ['x.clearbitjs.com/v2', 'reveal.clearbit.com', 'app.clearbit.com'], load: ['clearbitjs.com', 'clearbitscripts.com', 'clearbit.com'], cookies: ['cb_user_id', 'cb_anonymous_id', 'cb_group_id'] });
add('rb2b', 'RB2B', 'identity', { load: ['s3-us-west-2.amazonaws.com/b2bjsstore', 'b2bjsstore.s3.us-west-2.amazonaws.com', 'ddwl4m2hdecbv.cloudfront.net'] });
add('retention', 'Retention.com', 'identity', { load: ['s3-us-west-2.amazonaws.com/storejs', 's3-us-west-2.amazonaws.com/jsstore'] });
add('leadfeeder', 'Leadfeeder (Dealfront)', 'identity', { send: ['tr.lfeeder.com', 'tr-rc.lfeeder.com'], load: ['lfeeder.com'], cookies: ['_lfa'] });
add('albacross', 'Albacross', 'identity', { send: ['serve.albacross.com'], load: ['albacross.com'] });
add('warmly', 'Warmly', 'identity', { send: ['opps-api.getwarmly.com'], load: ['getwarmly.com'] });
add('apollo', 'Apollo website visitors', 'identity', { send: ['aplo-evnt.com'], load: ['assets.apollo.io/micro/website-tracker'] });

/* ---------- Analytics ---------- */
add('ga4', 'Google Analytics', 'analytics', {
  send: ['google-analytics.com/g/collect', 'analytics.google.com/g/collect', 'google-analytics.com/collect', 'google-analytics.com/j/collect', 'google-analytics.com/mp/collect', 'google-analytics.com/r/collect'],
  load: ['google-analytics.com', 'analytics.google.com', 'googleoptimize.com'], cookies: ['_ga', '_ga_*', '_gid', '_gat*'], account: /[?&]tid=((?:G|UA)-[A-Z0-9-]+)/, event: /[?&]en=([^&]+)/,
});
add('adobe-analytics', 'Adobe Analytics', 'analytics', { send: ['omtrdc.net', '2o7.net', 'adobedc.net/ee'], load: ['adobedc.net'], cookies: ['s_vi', 's_fid', 's_ecid', 'AMCV_*', 'AMCVS_*', 'kndctr_*'] });
add('heap', 'Heap', 'analytics', { send: ['heapanalytics.com/h', 'heapanalytics.com/api', 'c.us.heap-api.com'], load: ['cdn.heapanalytics.com', 'heapanalytics.com', 'heap-api.com'], cookies: ['_hp2_*', '_hp5_*'] });
add('mixpanel', 'Mixpanel', 'analytics', { send: ['api.mixpanel.com', 'api-js.mixpanel.com', 'api-eu.mixpanel.com'], load: ['cdn.mxpnl.com', 'mxpnl.com'], cookies: ['mp_*'] });
add('amplitude', 'Amplitude', 'analytics', { send: ['api.amplitude.com', 'api2.amplitude.com', 'api.eu.amplitude.com', 'api-sr.amplitude.com'], load: ['cdn.amplitude.com', 'amplitude.com'], cookies: ['AMP_*', 'amplitude_id*'] });
add('posthog', 'PostHog', 'analytics', { send: ['i.posthog.com/e', 'i.posthog.com/i', 'i.posthog.com/s', 'i.posthog.com/decide', 'app.posthog.com/e'], load: ['posthog.com'], cookies: ['ph_*'] });
add('matomo', 'Matomo', 'analytics', { send: ['matomo.cloud/matomo.php', 'innocraft.cloud'], load: ['matomo.cloud'], cookies: ['_pk_id*', '_pk_ses*'] });
add('piwikpro', 'Piwik PRO', 'analytics', { send: ['piwik.pro/ppms.php'], load: ['piwik.pro'], cookies: ['_pk_id*', 'stg_*'] });
add('parsely', 'Parse.ly', 'analytics', { send: ['p1.parsely.com', 'parsely.com/plogger'], load: ['parsely.com'], cookies: ['_parsely_visitor', '_parsely_session'] });
add('chartbeat', 'Chartbeat', 'analytics', { send: ['ping.chartbeat.net'], load: ['chartbeat.com', 'chartbeat.net'], cookies: ['_cb', '_chartbeat2', '_cb_svref'] });
add('statcounter', 'StatCounter', 'analytics', { send: ['c.statcounter.com'], load: ['statcounter.com'], cookies: ['sc_is_visitor_unique', 'is_unique'] });
add('baidu', 'Baidu Tongji', 'analytics', { send: ['hm.baidu.com/hm.gif'], load: ['hm.baidu.com'], cookies: ['Hm_lvt_*', 'Hm_lpvt_*'] });
add('jetpack-stats', 'Jetpack Stats', 'analytics', { send: ['pixel.wp.com'], load: ['stats.wp.com'] });
add('pendo', 'Pendo', 'analytics', { send: ['app.pendo.io/data', 'data.pendo.io'], load: ['cdn.pendo.io', 'pendo.io'], cookies: ['_pendo_*'] });

/* ---------- Session recording ---------- */
add('clarity', 'Microsoft Clarity', 'replay', { send: ['c.clarity.ms', 'clarity.ms/collect'], load: ['clarity.ms'], cookies: ['_clck', '_clsk', 'CLID'], account: /\/tag\/([a-z0-9]{6,14})/ });
add('hotjar', 'Hotjar', 'replay', { send: ['in.hotjar.com', 'content.hotjar.io', 'metrics.hotjar.io', 'ws.hotjar.com', 'vc.hotjar.io', 'surveystats.hotjar.io'], load: ['hotjar.com', 'hotjar.io'], cookies: ['_hjSession*', '_hjSessionUser*', '_hjTLDTest', '_hjid'], account: /hotjar-(\d+)\.js/ });
add('fullstory', 'Fullstory', 'replay', { send: ['rs.fullstory.com', 'rs.eu1.fullstory.com'], load: ['fullstory.com'], cookies: ['fs_uid', 'fs_lua', 'fs_cid'] });
add('contentsquare', 'Contentsquare', 'replay', { send: ['c.contentsquare.net', 'k-aus1.contentsquare.net', 'k-us1.contentsquare.net', 'k-eu1.contentsquare.net', 'srm.bf.contentsquare.net'], load: ['contentsquare.net', 'contentsquare.com'], cookies: ['_cs_c', '_cs_id', '_cs_s'] });
add('quantum-metric', 'Quantum Metric', 'replay', { send: ['ingest.quantummetric.com'], load: ['quantummetric.com'], cookies: ['QuantumMetricUserID', 'QuantumMetricSessionID'] });
add('logrocket', 'LogRocket', 'replay', { send: ['r.lr-ingest.io', 'r.lr-in-prod.com', 'r.lr-in.com', 'r.lgrckt-in.com', 'r.intake-lr.com'], load: ['cdn.logrocket.io', 'cdn.lr-ingest.io', 'cdn.lr-in-prod.com', 'cdn.lr-in.com', 'cdn.lgrckt-in.com', 'cdn.intake-lr.com'] });
add('mouseflow', 'Mouseflow', 'replay', { send: ['o2.mouseflow.com', 'n2.mouseflow.com'], load: ['mouseflow.com'], cookies: ['mf_user', 'mf_*'] });
add('luckyorange', 'Lucky Orange', 'replay', { send: ['pubsub.luckyorange.com', 'api-preview.luckyorange.com'], load: ['luckyorange.com', 'luckyorange.net'], cookies: ['_lo_uid', '_lo_v', '__lotl'] });
add('crazyegg', 'Crazy Egg', 'replay', { send: ['tracking.crazyegg.com', 'pagestates-tracking.crazyegg.com', 'assets-tracking.crazyegg.com'], load: ['crazyegg.com'], cookies: ['_ce.s', '_ce.clock_data', 'cebs*'] });
add('smartlook', 'Smartlook', 'replay', { send: ['rec.smartlook.com', 'writer.eu.smartlook.cloud', 'writer.us.smartlook.cloud'], load: ['web-sdk.smartlook.com', 'smartlook.com', 'smartlook.cloud'] });
add('inspectlet', 'Inspectlet', 'replay', { send: ['hn.inspectlet.com'], load: ['inspectlet.com'], cookies: ['__insp_*'] });

/* ---------- Attribution ---------- */
add('triplewhale', 'Triple Whale', 'attribution', { send: ['api.config-security.com'], load: ['conf.config-security.com', 'triplewhale-pixel.web.app', 'config-security.com'], cookies: ['di_pmt_wt', 'TriplePixel*'] });
add('northbeam', 'Northbeam', 'attribution', { send: ['i.northbeam.io'], load: ['j.northbeam.io', 'northbeam.io'], cookies: ['_nb_*'] });
add('rockerbox', 'Rockerbox', 'attribution', { send: ['getrockerbox.com/pixel'], load: ['getrockerbox.com'] });
add('hyros', 'Hyros', 'attribution', { send: ['hyros.com/v1'], load: ['hyros.com'] });
add('branch', 'Branch', 'attribution', { send: ['api2.branch.io', 'api3.branch.io'], load: ['cdn.branch.io', 'app.link'], cookies: ['_s'] });
add('appsflyer', 'AppsFlyer', 'attribution', { send: ['wa.appsflyer.com', 'wa.onelink.me'], load: ['websdk.appsflyer.com', 'appsflyer.com'], cookies: ['afUserId', 'AF_SYNC'] });
add('elevar', 'Elevar', 'attribution', { load: ['shopify-gtm-suite.getelevar.com', 'getelevar.com'] });
add('invoca', 'Invoca', 'attribution', { send: ['pnapi.invoca.net'], load: ['solutions.invocacdn.com', 'invocacdn.com', 'invoca.net'], cookies: ['invoca_session'] });
add('callrail', 'CallRail', 'attribution', { send: ['js.callrail.com/group'], load: ['cdn.callrail.com', 'callrail.com'], cookies: ['calltrk_*'] });

/* ---------- Email, SMS and marketing automation ---------- */
add('klaviyo', 'Klaviyo', 'marketing', { send: ['a.klaviyo.com', 'static-tracking.klaviyo.com', 'fast.a.klaviyo.com'], load: ['klaviyo.com'], cookies: ['__kla_id'] });
add('hubspot', 'HubSpot', 'marketing', { send: ['track.hubspot.com', 'track-na2.hubspot.com', 'track-eu1.hubspot.com', 'forms.hubspot.com'], load: ['js.hs-scripts.com', 'js.hs-analytics.net', 'hs-scripts.com', 'hs-analytics.net', 'js.hscollectedforms.net', 'js.hsforms.net', 'hubspot.com'], cookies: ['hubspotutk', '__hstc', '__hssc', '__hssrc'] });
add('attentive', 'Attentive', 'marketing', { send: ['events.attentivemobile.com', 'attentivemobile.com'], load: ['cdn.attn.tv', 'attn.tv'], cookies: ['_attn_*', '__attentive_*'] });
add('postscript', 'Postscript', 'marketing', { send: ['sdk-api-proxy.postscript.io'], load: ['sdk.postscript.io', 'postscript.io'] });
add('omnisend', 'Omnisend', 'marketing', { send: ['wt.omnisendlink.com'], load: ['omnisnippet1.com', 'omnisend.com'], cookies: ['omnisendSessionID', 'omnisendContactID'] });
add('mailchimp', 'Mailchimp', 'marketing', { load: ['chimpstatic.com', 'list-manage.com'], cookies: ['_mcid', 'mailchimp_landing_site'] });
add('activecampaign', 'ActiveCampaign', 'marketing', { send: ['trackcmp.net'], load: ['diffuser-cdn.app-us1.com', 'prism.app-us1.com'], cookies: ['prism_*'] });
add('customerio', 'Customer.io', 'marketing', { send: ['track.customer.io'], load: ['assets.customer.io'], cookies: ['_cio', '_cioid'] });
add('braze', 'Braze', 'marketing', { send: ['sdk.iad-01.braze.com', 'sdk.iad-03.braze.com', 'sdk.iad-05.braze.com', 'sdk.iad-06.braze.com', 'sdk.iad-07.braze.com', 'sdk.us-08.braze.com', 'sdk.fra-01.braze.eu'], load: ['js.appboycdn.com', 'braze.com'], cookies: ['ab.storage.*'] });
add('marketo', 'Marketo', 'marketing', { send: ['mktoresp.com'], load: ['munchkin.marketo.net', 'marketo.net', 'marketo.com'], cookies: ['_mkto_trk'] });
add('pardot', 'Salesforce Pardot', 'marketing', { send: ['pi.pardot.com/analytics', 'pardot.com/analytics'], load: ['pi.pardot.com', 'pardot.com'], cookies: ['visitor_id*', 'pi_opt_in*', 'lpv*'] });
add('salesforce-interaction', 'Salesforce Interaction Studio', 'marketing', { send: ['evergage.com/api2', 'evgnet.com/api2'], load: ['cdn.evgnet.com', 'evergage.com', 'evgnet.com'], cookies: ['_evga_*', '_sfid_*'] });
add('listrak', 'Listrak', 'marketing', { send: ['s1.listrakbi.com', 'at1.listrakbi.com', 'sca1.listrakbi.com'], load: ['cdn.listrakbi.com', 'listrakbi.com'] });
add('bluecore', 'Bluecore', 'marketing', { send: ['api.bluecore.com', 'onsitestats.bluecore.com'], load: ['bluecore.com'], cookies: ['bc_invalidateUrlCache_*'] });
add('drip', 'Drip', 'marketing', { send: ['api.getdrip.com'], load: ['tag.getdrip.com', 'getdrip.com'] });
add('justuno', 'Justuno', 'marketing', { load: ['cdn.justuno.com', 'my.jst.ai', 'justuno.com', 'jst.ai'], cookies: ['_ju_dc', '_ju_dm', '_ju_dn'] });
add('privy', 'Privy', 'marketing', { send: ['events.privy.com', 'api.privy.com'], load: ['widget.privy.com', 'privy.com'], cookies: ['_privy_*'] });
add('optinmonster', 'OptinMonster', 'marketing', { load: ['a.omappapi.com', 'a.opmnstr.com', 'omappapi.com', 'opmnstr.com'] });

/* ---------- Customer data platforms ---------- */
add('segment', 'Segment', 'cdp', { send: ['api.segment.io', 'api.segment.com'], load: ['cdn.segment.com', 'cdn.segment.io'], cookies: ['ajs_anonymous_id', 'ajs_user_id'], account: /analytics\.js\/v1\/([A-Za-z0-9]+)\// });
add('rudderstack', 'RudderStack', 'cdp', { send: ['dataplane.rudderstack.com', 'hosted.rudderlabs.com'], load: ['cdn.rudderlabs.com', 'rudderlabs.com'], cookies: ['rl_*'] });
add('mparticle', 'mParticle', 'cdp', { send: ['identity.mparticle.com', 'jssdks.mparticle.com'], load: ['jssdkcdns.mparticle.com', 'mparticle.com'], cookies: ['mprtcl-*'] });
add('tealium-collect', 'Tealium EventStream', 'cdp', { send: ['collect.tealiumiq.com', 'datacloud.tealiumiq.com', 'visitor-service.tealiumiq.com'], cookies: ['utag_main*'] });
add('blueconic', 'BlueConic', 'cdp', { send: ['blueconic.net/DG'], load: ['blueconic.net'], cookies: ['BCSessionID'] });

/* ---------- Testing and personalization ---------- */
add('optimizely', 'Optimizely', 'testing', { send: ['logx.optimizely.com'], load: ['cdn.optimizely.com', 'optimizely.com'], cookies: ['optimizelyEndUserId', 'optimizelySession'] });
add('vwo', 'VWO', 'testing', { send: ['dev.visualwebsiteoptimizer.com/v.gif', 'dev.visualwebsiteoptimizer.com/l.gif'], load: ['visualwebsiteoptimizer.com'], cookies: ['_vwo_*', '_vis_opt_*'] });
add('abtasty', 'AB Tasty', 'testing', { send: ['ariane.abtasty.com'], load: ['try.abtasty.com', 'abtasty.com'], cookies: ['ABTasty', 'ABTastySession'] });
add('dynamic-yield', 'Dynamic Yield', 'testing', { send: ['rcom.dynamicyield.com', 'async-px.dynamicyield.com', 'px.dynamicyield.com'], load: ['cdn.dynamicyield.com', 'dynamicyield.com'], cookies: ['_dyid', '_dyjsession', '_dycst'] });
add('monetate', 'Monetate', 'testing', { send: ['f.monetate.net'], load: ['monetate.net'], cookies: ['mt.v'] });
add('kameleoon', 'Kameleoon', 'testing', { load: ['kameleoon.eu', 'kameleoon.com', 'kameleoon.io', 'kameleoon.net'], cookies: ['kameleoonVisitorCode'] });
add('convert', 'Convert', 'testing', { load: ['convertexperiments.com'], cookies: ['_conv_v', '_conv_s'] });
add('nosto', 'Nosto', 'testing', { send: ['connect.nosto.com/ev1'], load: ['nosto.com'], cookies: ['2c.cId'] });

/* ---------- Chat ---------- */
for (const [id, name, hosts] of [
  ['intercom', 'Intercom', ['intercom.io', 'intercomcdn.com']], ['drift', 'Drift', ['driftt.com', 'drift.com']],
  ['zendesk', 'Zendesk', ['zdassets.com', 'zopim.com']], ['tawk', 'tawk.to', ['tawk.to']], ['livechat', 'LiveChat', ['livechatinc.com', 'livechat.com']],
  ['gorgias', 'Gorgias', ['gorgias.chat', 'gorgias.io']], ['tidio', 'Tidio', ['tidio.co', 'tidiochat.com']], ['crisp', 'Crisp', ['crisp.chat']],
  ['olark', 'Olark', ['olark.com']], ['hubspot-chat', 'HubSpot chat', ['usemessages.com']], ['liveperson', 'LivePerson', ['liveperson.net', 'lpsnmedia.net']],
  ['freshchat', 'Freshchat', ['freshchat.com', 'freshworks.com']], ['podium', 'Podium', ['podium.com']],
]) add(id, name, 'chat', { load: hosts });

/* ---------- Embeds and widgets ---------- */
add('youtube', 'YouTube embed', 'embed', { load: ['youtube.com', 'youtube-nocookie.com', 'ytimg.com', 'googlevideo.com', 'static.doubleclick.net/instream'], cookies: ['VISITOR_INFO1_LIVE', 'YSC', 'VISITOR_PRIVACY_METADATA'] });
add('vimeo', 'Vimeo embed', 'embed', { load: ['vimeo.com', 'vimeocdn.com'], cookies: ['vuid'] });
add('wistia', 'Wistia', 'embed', { send: ['pipedream.wistia.com', 'distillery.wistia.com'], load: ['wistia.com', 'wistia.net'] });
add('x-embed', 'X (Twitter) embed', 'embed', { load: ['platform.twitter.com', 'syndication.twitter.com', 'platform.x.com'] });
add('facebook-embed', 'Facebook embed', 'embed', { load: ['facebook.com/plugins', 'staticxx.facebook.com'] });
add('instagram-embed', 'Instagram embed', 'embed', { load: ['instagram.com', 'cdninstagram.com'] });
add('tiktok-embed', 'TikTok embed', 'embed', { load: ['tiktok.com/embed', 'tiktokcdn-us.com', 'tiktokcdn.com'] });
add('spotify-embed', 'Spotify embed', 'embed', { load: ['open.spotify.com'] });
for (const [id, name, hosts] of [
  ['yotpo', 'Yotpo', ['yotpo.com']], ['bazaarvoice', 'Bazaarvoice', ['bazaarvoice.com']], ['trustpilot', 'Trustpilot', ['trustpilot.com']], ['judgeme', 'Judge.me', ['judge.me', 'judgeme.imgix.net']],
  ['loox', 'Loox', ['loox.io']], ['okendo', 'Okendo', ['okendo.io']], ['stamped', 'Stamped', ['stamped.io']], ['powerreviews', 'PowerReviews', ['powerreviews.com']], ['elfsight', 'Elfsight', ['elfsight.com', 'elfsightcdn.com']],
  ['calendly', 'Calendly', ['calendly.com']], ['typeform', 'Typeform', ['typeform.com']], ['curalate', 'Curalate', ['curalate.com']],
]) add(id, name, 'widget', { load: hosts });

/* ---------- Tag managers ---------- */
add('gtm', 'Google Tag Manager', 'tagmanager', { load: ['googletagmanager.com'], account: /[?&]id=((?:GTM|G|AW|DC|GT|UA|MC)-[A-Z0-9-]+)/ });
add('adobe-launch', 'Adobe Tags (Launch)', 'tagmanager', { load: ['assets.adobedtm.com'], account: /adobedtm\.com\/([^?]+?)\.min\.js/ });
add('tealium', 'Tealium iQ', 'tagmanager', { load: ['tags.tiqcdn.com', 'tiqcdn.com'], account: /utag\/([^/]+\/[^/]+)\// });
add('ensighten', 'Ensighten', 'tagmanager', { load: ['nexus.ensighten.com'] });
add('commanders-act', 'Commanders Act', 'tagmanager', { load: ['cdn.tagcommander.com', 'tagcommander.com'] });

/* ---------- Consent tools ---------- */
for (const [id, name, hosts, cookies] of [
  ['onetrust', 'OneTrust', ['cookielaw.org', 'onetrust.com', 'cookiepro.com', 'onetrust.io'], ['OptanonConsent', 'OptanonAlertBoxClosed']],
  ['cookiebot', 'Cookiebot', ['cookiebot.com', 'cookiebot.eu'], ['CookieConsent']],
  ['cookieyes', 'CookieYes', ['cookieyes.com', 'cdn-cookieyes.com'], ['cookieyes-consent']],
  ['usercentrics', 'Usercentrics', ['usercentrics.eu', 'usercentrics.com'], ['uc_settings']],
  ['termly', 'Termly', ['termly.io'], ['TERMLY_API_CACHE']],
  ['osano', 'Osano', ['osano.com'], ['osano_consentmanager']],
  ['trustarc', 'TrustArc', ['trustarc.com', 'truste.com'], ['notice_preferences', 'notice_gdpr_prefs', 'cmapi_cookie_privacy']],
  ['didomi', 'Didomi', ['privacy-center.org', 'didomi.io'], ['didomi_token']],
  ['iubenda', 'iubenda', ['iubenda.com'], ['_iub_cs-*']],
  ['sourcepoint', 'Sourcepoint', ['privacy-mgmt.com', 'sourcepoint.mgr.consensu.org'], ['consentUUID']],
  ['ketch', 'Ketch', ['ketchcdn.com', 'ketchjs.com', 'ketch.com'], ['_swb', '_ketch_consent_v1_']],
  ['transcend', 'Transcend', ['transcend.io', 'transcend-cdn.com', 'trcmpcdn.com'], ['tcm']],
  ['securiti', 'Securiti', ['securiti.ai'], ['__privaci_*']],
  ['cookie-script', 'Cookie-Script', ['cookie-script.com'], ['CookieScriptConsent']],
  ['inmobi', 'InMobi Choice', ['cmp.inmobi.com', 'cmp.quantcast.com', 'choice.faktor.io'], ['addtl_consent']],
  ['enzuzo', 'Enzuzo', ['enzuzo.com'], []], ['pandectes', 'Pandectes', ['pandectes.io'], ['_pandectes_gdpr']],
  ['cookiehub', 'CookieHub', ['cookiehub.net', 'cookiehub.eu', 'cookiehub.com'], ['cookiehub']],
  ['axeptio', 'Axeptio', ['axept.io', 'axeptio.eu'], ['axeptio_cookies']], ['clym', 'Clym', ['clym-sdk.net', 'clym.io'], []],
  ['civic', 'Civic Cookie Control', ['civiccomputing.com'], ['CookieControl']],
  ['datagrail', 'DataGrail', ['datagrail.io', 'consentjs.datagrailcdn.com'], []],
  ['truevault', 'TrueVault', ['truevaultcdn.com', 'truevault.com'], []], ['consentmo', 'Consentmo', ['consentmo.com'], []], ['avada-cookie', 'Avada Cookie Bar', ['cookie.avada.io', 'cdn-cookie.avada.io'], []],
  ['google-funding-choices', 'Google Privacy & messaging', ['fundingchoicesmessages.google.com'], ['FCCDCF', 'FCNEC']],
]) add(id, name, 'consent', { load: hosts, cookies });

/* ---------- Needed to run the page ---------- */
add('shopify', 'Shopify platform', 'platform', { load: ['shopify.com', 'shopifycdn.com', 'shopifycdn.net', 'shopifysvc.com', 'shop.app', 'shopifycloud.com', 'shopifyinbox.com'], cookies: ['_shopify_y', '_shopify_s', '_shopify_essential', 'cart', 'cart_currency', 'localization'] });
add('wordpress-com', 'WordPress.com', 'platform', { load: ['wp.com', 'wordpress.com', 'gravatar.com'] });
add('squarespace', 'Squarespace', 'platform', { load: ['squarespace.com', 'squarespace-cdn.com', 'sqspcdn.com'] });
add('wix', 'Wix', 'platform', { load: ['wix.com', 'wixstatic.com', 'parastorage.com', 'wixapps.net'] });
add('webflow', 'Webflow', 'platform', { load: ['website-files.com', 'webflow.com', 'webflow.io'] });
add('bigcommerce', 'BigCommerce', 'platform', { load: ['bigcommerce.com'] });
for (const [id, name, hosts] of [
  ['stripe', 'Stripe', ['stripe.com', 'stripe.network']], ['paypal', 'PayPal', ['paypal.com', 'paypalobjects.com', 'braintreegateway.com', 'braintree-api.com']], ['klarna', 'Klarna', ['klarna.com', 'klarnacdn.net', 'klarnaservices.com']],
  ['afterpay', 'Afterpay', ['afterpay.com', 'squarecdn.com', 'squareup.com', 'cash.app']], ['affirm', 'Affirm', ['affirm.com']], ['sezzle', 'Sezzle', ['sezzle.com']], ['google-pay', 'Google Pay', ['pay.google.com']], ['apple-pay', 'Apple Pay', ['cdn-apple.com']],
]) add(id, name, 'payments', { load: hosts });
for (const [id, name, hosts] of [
  ['recaptcha', 'reCAPTCHA', ['google.com/recaptcha', 'gstatic.com/recaptcha', 'recaptcha.net']], ['hcaptcha', 'hCaptcha', ['hcaptcha.com']], ['turnstile', 'Cloudflare Turnstile', ['challenges.cloudflare.com']],
  ['datadome', 'DataDome', ['datadome.co', 'captcha-delivery.com']], ['perimeterx', 'HUMAN (PerimeterX)', ['perimeterx.net', 'px-cdn.net', 'px-cloud.net', 'px-client.net']], ['signifyd', 'Signifyd', ['signifyd.com']], ['forter', 'Forter', ['forter.com']], ['riskified', 'Riskified', ['riskified.com']], ['kount', 'Kount', ['kaptcha.com', 'kount.net']],
]) add(id, name, 'security', { load: hosts });
for (const [id, name, hosts] of [
  ['newrelic', 'New Relic', ['newrelic.com', 'nr-data.net']], ['datadog', 'Datadog', ['datadoghq.com', 'datadoghq-browser-agent.com', 'datadoghq.eu']], ['sentry', 'Sentry', ['sentry.io', 'sentry-cdn.com']],
  ['bugsnag', 'BugSnag', ['bugsnag.com']], ['rollbar', 'Rollbar', ['rollbar.com']], ['dynatrace', 'Dynatrace', ['dynatrace.com', 'dynatrace-managed.com']], ['akamai-mpulse', 'Akamai mPulse', ['go-mpulse.net', 'akstat.io']], ['speedcurve', 'SpeedCurve', ['speedcurve.com']], ['raygun', 'Raygun', ['raygun.io', 'raygun.com']], ['yottaa', 'Yottaa', ['yottaa.com', 'yottaa.net']], ['honeycomb', 'Honeycomb', ['honeycomb.io']],
]) add(id, name, 'monitoring', { load: hosts });
for (const [id, name, hosts] of [
  ['plausible', 'Plausible', ['plausible.io']], ['fathom', 'Fathom', ['usefathom.com']], ['simple-analytics', 'Simple Analytics', ['simpleanalyticscdn.com', 'simpleanalytics.com']], ['umami', 'Umami', ['umami.is', 'umami.dev']],
  ['cloudflare-insights', 'Cloudflare Web Analytics', ['cloudflareinsights.com']], ['vercel-insights', 'Vercel Analytics', ['va.vercel-scripts.com', 'vitals.vercel-insights.com']], ['ahrefs-analytics', 'Ahrefs Web Analytics', ['analytics.ahrefs.com']],
]) add(id, name, 'private', { load: hosts });
for (const [id, name, hosts] of [
  ['google-fonts', 'Google Fonts', ['fonts.googleapis.com', 'fonts.gstatic.com']], ['google-static', 'Google static files', ['gstatic.com', 'ajax.googleapis.com', 'apis.google.com', 'accounts.google.com']], ['google-maps', 'Google Maps', ['maps.googleapis.com', 'maps.gstatic.com', 'maps.google.com', 'google.com/maps', 'mapsresources-pa.googleapis.com']],
  ['adobe-fonts', 'Adobe Fonts', ['use.typekit.net', 'p.typekit.net', 'typekit.net']], ['font-awesome', 'Font Awesome', ['fontawesome.com']], ['cdnjs', 'cdnjs', ['cdnjs.cloudflare.com']], ['jsdelivr', 'jsDelivr', ['jsdelivr.net']], ['unpkg', 'unpkg', ['unpkg.com']],
  ['jquery', 'jQuery CDN', ['code.jquery.com']], ['bootstrap', 'BootstrapCDN', ['bootstrapcdn.com']], ['cloudfront', 'Amazon CloudFront', ['cloudfront.net']], ['cloudinary', 'Cloudinary', ['cloudinary.com']], ['imgix', 'imgix', ['imgix.net']], ['accessibe', 'accessiBe', ['acsbapp.com', 'acsbap.com']], ['userway', 'UserWay', ['userway.org']],
]) add(id, name, 'cdn', { load: hosts });

export const VENDORS = list;
export const byId = new Map(list.map((v) => [v.id, v]));

/* ---------- Matching ---------- */
const index = new Map();
for (const vendor of list) for (const action of ['send', 'load']) for (const pattern of vendor[action]) {
  const slash = pattern.indexOf('/');
  const host = slash < 0 ? pattern : pattern.slice(0, slash);
  const path = slash < 0 ? '' : pattern.slice(slash);
  if (!index.has(host)) index.set(host, []);
  index.get(host).push({ path, action, vendor });
}
for (const rules of index.values()) rules.sort((a, b) => b.path.length - a.path.length);

/** Google serves ad pixels from country domains such as www.google.co.uk. */
const normalHost = (host) => host.replace(/^((?:[a-z0-9-]+\.)*)google\.(?:com?\.)?[a-z]{2,3}$/, '$1google.com');

const LIBRARY = /\.(?:js|mjs|css|woff2?)(?:$|\?)/i;

/** Shopify passes the scripts of some apps on from its own address: cdn.shopify.com/proxy/<long number>/<host>/<path>. This is where they come from. */
export const realAddress = (url) => url.replace(/^https:\/\/cdn\.shopify\.com\/proxy\/[0-9a-f]{32,}\/(?=[a-z0-9-]+(?:\.[a-z0-9-]+)+\/)/i, 'https://');

/**
 * Work out which service a request goes to.
 * @returns {{ vendor: object, action: 'send'|'load', proxied?: boolean } | null}
 */
export function identify(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return null; }
  if (!/^(https?|wss?):$/.test(url.protocol)) return null;
  const real = realAddress(rawUrl);
  if (real !== rawUrl) return identify(real) || { vendor: byId.get('shopify'), action: 'load' };
  const labels = normalHost(url.hostname).split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const rules = index.get(labels.slice(i).join('.'));
    const rule = rules?.find((r) => url.pathname.startsWith(r.path) || (r.path.length > 1 && r.path.endsWith('/') && url.pathname === r.path.slice(0, -1)));
    if (rule) {
      // Some vendors serve their library from the same host that receives events.
      const action = rule.action === 'send' && !rule.path && LIBRARY.test(url.pathname) ? 'load' : rule.action;
      // Google Ads and Floodlight share addresses; the account prefix tells them apart.
      if (rule.vendor.id === 'google-ads' && /^DC-/.test(url.searchParams.get('tid') || '')) return { vendor: byId.get('floodlight'), action };
      return { vendor: rule.vendor, action };
    }
  }
  return identifyProxied(url);
}

/** Tags that were moved onto the site's own domain still have recognizable requests. */
function identifyProxied(url) {
  const q = url.searchParams;
  if (q.get('v') === '2' && /^G-/.test(q.get('tid') || '') && /\/collect$/.test(url.pathname)) return { vendor: byId.get('ga4'), action: 'send', proxied: true };
  if (/^AW-/.test(q.get('tid') || '') && /\/collect$/.test(url.pathname)) return { vendor: byId.get('google-ads'), action: 'send', proxied: true };
  if (/\/(gtm\.js|gtag\/js|gtag\/destination)$/.test(url.pathname) && /^(GTM|G|AW|DC|GT)-/.test(q.get('id') || '')) return { vendor: byId.get('gtm'), action: 'load', proxied: true };
  if (/^\/b\/ss\/[^/]+\/\d+/.test(url.pathname)) return { vendor: byId.get('adobe-analytics'), action: 'send', proxied: true };
  if (/\/matomo\.php$|\/piwik\.php$/.test(url.pathname)) return { vendor: byId.get('matomo'), action: 'send', proxied: true };
  if (/\/tr\/?$/.test(url.pathname) && /^\d{10,20}$/.test(q.get('id') || '') && q.has('ev')) return { vendor: byId.get('meta'), action: 'send', proxied: true };
  return null;
}

const wildcard = (pattern) => (pattern.endsWith('*') ? { prefix: pattern.slice(0, -1) } : { exact: pattern });
const cookieRules = list.flatMap((vendor) => vendor.cookies.map((c) => ({ vendor, ...wildcard(c) })));
// Names this short are too common to pin on a vendor without also checking the domain.
const AMBIGUOUS = new Set(['i', 'mc', 'UID', 'uuid', 'fr', '_s', 'A3', 'audit', 'visitorId', 'cart', 'tcm']);

/** Every service known to use a host or its parent domain, ignoring the path. */
function ownersOf(host) {
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join('.');
    const rules = index.get(suffix);
    if (rules) return [...new Set(rules.map((r) => r.vendor))];
  }
  return [];
}

/** Work out which service set a cookie, from its name (and domain for generic names). */
export function identifyCookie(name, domain = '') {
  const host = domain.replace(/^\./, '');
  const owners = host ? ownersOf(host) : [];
  for (const rule of cookieRules) {
    if (!(rule.exact ? name === rule.exact : name.startsWith(rule.prefix))) continue;
    if (AMBIGUOUS.has(name) && !owners.includes(rule.vendor)) continue;
    return rule.vendor;
  }
  // A host shared by several services, such as google.com, says nothing about which one set the cookie.
  return owners.length === 1 ? owners[0] : null;
}

const pick = (match) => (match ? decodeURIComponent((match.slice(1).find(Boolean) || '').replace(/\+/g, ' ')) : null);
const safely = (fn) => { try { return fn(); } catch { return null; } };

/** The pixel, container or account number in a request, which is public and helps find the tag. */
export const accountOf = (vendor, url) => (vendor.account ? safely(() => pick(url.match(vendor.account))) : null);

/** The event name, such as PageView or Purchase. */
export const eventOf = (vendor, url, body = '') => (vendor.event ? safely(() => pick(url.match(vendor.event) || body.match(vendor.event))) : null);
