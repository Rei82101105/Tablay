'use strict'
// Node entry for testing the complete distribution. Browser installations
// use host-model.js followed only by the installed providers below.
const host=require('./host-model.js')
const base=require('../kernel/base.js')
host.localQuery=require('./local-query.js')
require('../plugins/full/model.js')(host)
require('../plugins/bookmarks/model.js')(host,base)
require('../plugins/bookmarks/file-model.js')(host,base)
require('../plugins/bookmarks/file-formats.js')(host)
require('../plugins/bookmarks/sync-model.js')(host,base)
require('../plugins/omni/model.js')(host)
module.exports=host
