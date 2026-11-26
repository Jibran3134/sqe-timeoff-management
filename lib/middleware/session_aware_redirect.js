
"use strict";

/*
  Because a bug in express-session middleware, when working
  with async stores we need explicitly wait until session
  changes are saved before proceeding farther, otherwise
  user ends up on next page quicker than session storage saves
  changes.

  More details are here: https://github.com/expressjs/session/pull/69

  Add new special redirect function to the res object to be session aware.

  TODO: Consider to completly substitute redirect function with new logic.
*/
module.exports = function(req, res, next){

   res.redirect_with_session = function(a,b){
        const args = arguments.length === 2 ? [a,b] : [a];
        const target = args.at(-1);
        let safe = false;
        if (typeof target === 'string' && !/[\\\u0000-\u0020]/.test(target) && !/^[a-z][a-z\d+.-]*:/i.test(target)) {
            try { safe = new URL(target, 'https://internal.invalid').origin === 'https://internal.invalid'; }
            catch { safe = false; }
        }
        if (!safe) args[args.length - 1] = '/';
        let completed = false;
        req.session.save(function(error){
            if (completed) return;
            completed = true;
            if (error) return next(error);
            if (res.headersSent) return;
            res.redirect.apply(res, args);
        });
        return true;
    };

    next();
};
